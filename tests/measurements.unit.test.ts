import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FindingsPane } from "@/components/FindingsPane";
import { extractDocumentClauses } from "@/lib/extraction/service";
import { ensureDocumentFacts } from "@/lib/facts/service";
import bn from "@/lib/i18n/bn.json";
import en from "@/lib/i18n/en.json";
import type { Messages } from "@/lib/i18n";
import {
  DEFAULT_PLACEHOLDER_PRICING,
  GeminiLlmClient,
  type GenerateJsonResult,
  type LlmClient,
  LlmError,
  MODEL_PRICING_USD_PER_1M,
  PRICING_ESTIMATE_NOTICE,
  PRICING_TIER_LABEL,
  estimateAnalysisCostUsd,
  estimateCallCostUsd,
  getModelPricing,
  setLlmClientForTesting,
} from "@/lib/llm";
import {
  buildAnalysisMetrics,
  computeTotalAnalysisDurationMs,
  formatAnalysisSummaryText,
} from "@/lib/measurements";
import {
  computeMedian,
  computeRunStats,
  formatRunStatsReport,
  type StoredExtractionRunTelemetry,
  type StoredFactsRunTelemetry,
} from "@/scripts/run-stats";

// In-memory fake Supabase store scoped only to this unit test file
interface FakeDbState {
  documents: Array<Record<string, unknown>>;
  document_pages: Array<Record<string, unknown>>;
  extraction_runs: Array<Record<string, unknown>>;
  clauses: Array<Record<string, unknown>>;
  facts_runs: Array<Record<string, unknown>>;
  playbooks: Array<Record<string, unknown>>;
  findings: Array<Record<string, unknown>>;
}

let fakeDb: FakeDbState;
let idCounter = 1;

function nextUuid(prefix: string): string {
  const suffix = String(idCounter++).padStart(12, "0");
  return `${prefix}-0000-4000-8000-${suffix}`;
}

function createFakeSupabaseAdmin(state: FakeDbState) {
  function applyFilters(
    rows: Array<Record<string, unknown>>,
    filters: Array<(row: Record<string, unknown>) => boolean>,
  ) {
    return rows.filter((r) => filters.every((fn) => fn(r)));
  }

  function makeBuilder(table: keyof FakeDbState) {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    const orders: Array<{ col: string; ascending: boolean }> = [];
    let limitCount: number | null = null;
    let isHead = false;
    let op: "select" | "insert" | "update" = "select";
    let payload: unknown = null;

    const execute = (): {
      data: unknown;
      error: null;
      count?: number;
    } => {
      const tableRows = state[table];

      if (op === "insert") {
        const items = (Array.isArray(payload) ? payload : [payload]).map((item) => {
          const obj = { ...(item as Record<string, unknown>) };
          if (!obj.id) obj.id = nextUuid("00000001");
          if (!obj.created_at) obj.created_at = new Date().toISOString();
          return obj;
        });
        tableRows.push(...items);
        return { data: Array.isArray(payload) ? items : items[0], error: null };
      }

      if (op === "update") {
        const matched = applyFilters(tableRows, filters);
        const patch = payload as Record<string, unknown>;
        for (const row of matched) {
          Object.assign(row, patch);
        }
        return { data: matched, error: null };
      }

      let result = applyFilters(tableRows, filters);
      if (orders.length > 0) {
        result = [...result].sort((a, b) => {
          for (const ord of orders) {
            const av = a[ord.col];
            const bv = b[ord.col];
            if (av === bv) continue;
            if (av === undefined || av === null) return 1;
            if (bv === undefined || bv === null) return -1;
            const cmp = av < bv ? -1 : 1;
            return ord.ascending ? cmp : -cmp;
          }
          return 0;
        });
      }
      if (limitCount !== null) {
        result = result.slice(0, limitCount);
      }
      if (isHead) {
        return { data: null, error: null, count: result.length };
      }
      return { data: result, error: null };
    };

    const builder = {
      select(_cols?: string, opts?: { count?: string; head?: boolean }) {
        if (opts?.head) isHead = true;
        return builder;
      },
      insert(data: unknown) {
        op = "insert";
        payload = data;
        return builder;
      },
      update(data: unknown) {
        op = "update";
        payload = data;
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      in(col: string, vals: unknown[]) {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      is(col: string, val: unknown) {
        filters.push((r) => (r[col] ?? null) === val);
        return builder;
      },
      gte(col: string, val: string | number) {
        filters.push((r) => {
          const rv = r[col];
          return rv !== undefined && rv !== null && String(rv) >= String(val);
        });
        return builder;
      },
      lt(col: string, val: string | number) {
        filters.push((r) => {
          const rv = r[col];
          return rv !== undefined && rv !== null && String(rv) < String(val);
        });
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orders.push({ col, ascending: opts?.ascending ?? true });
        return builder;
      },
      limit(n: number) {
        limitCount = n;
        return builder;
      },
      async maybeSingle() {
        const res = execute();
        const rows = Array.isArray(res.data) ? res.data : [res.data];
        return { data: rows[0] ?? null, error: null };
      },
      async single() {
        const res = execute();
        const rows = Array.isArray(res.data) ? res.data : [res.data];
        return { data: rows[0] ?? null, error: null };
      },
      then<TResult1 = unknown, TResult2 = never>(
        onfulfilled?: ((value: { data: unknown; error: null; count?: number }) => TResult1 | PromiseLike<TResult1>) | null,
        onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
      ) {
        return Promise.resolve(execute()).then(onfulfilled, onrejected);
      },
    };

    return builder;
  }

  return {
    from(table: keyof FakeDbState) {
      return makeBuilder(table);
    },
    async rpc(fnName: string, args: { p_document_id: string; p_findings: Array<Record<string, unknown>> }) {
      if (fnName === "replace_document_findings") {
        state.findings = state.findings.filter((f) => f.document_id !== args.p_document_id);
        const inserted = args.p_findings.map((f) => ({
          ...f,
          id: nextUuid("f0000000"),
          created_at: new Date().toISOString(),
        }));
        state.findings.push(...inserted);
        return { data: inserted, error: null };
      }
      return { data: null, error: null };
    },
  };
}

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseAdminClient: () => createFakeSupabaseAdmin(fakeDb),
}));

describe("Phase 8 pricing config and cost estimation", () => {
  it("labels pricing clearly as placeholder equivalent paid-tier estimate", () => {
    expect(PRICING_TIER_LABEL).toBe("equivalent paid-tier estimate");
    expect(PRICING_ESTIMATE_NOTICE).toBe("estimate, check current Google pricing");
    expect(MODEL_PRICING_USD_PER_1M["gemini-3.6-flash"].isPlaceholderEstimate).toBe(true);
    expect(DEFAULT_PLACEHOLDER_PRICING.isPlaceholderEstimate).toBe(true);
  });

  it("resolves model pricing case-insensitively and falls back safely for unknown models", () => {
    const known = getModelPricing("models/Gemini-3.6-Flash");
    expect(known.matchedModel).toBe(true);
    expect(known.model).toBe("gemini-3.6-flash");
    expect(known.pricing).toEqual(MODEL_PRICING_USD_PER_1M["gemini-3.6-flash"]);

    const unknown = getModelPricing("gemini-future-experimental");
    expect(unknown.matchedModel).toBe(false);
    expect(unknown.pricing).toEqual(DEFAULT_PLACEHOLDER_PRICING);
  });

  it("computes USD cost accurately for single and multi-call analyses (including fallback model)", () => {
    const flashRates = MODEL_PRICING_USD_PER_1M["gemini-3.6-flash"];
    const proRates = MODEL_PRICING_USD_PER_1M["gemini-2.5-pro"];

    const single = estimateCallCostUsd({
      model: "gemini-3.6-flash",
      inputTokens: 10_000,
      outputTokens: 2_400,
    });
    const expectedSingleInput = (10_000 / 1_000_000) * flashRates.inputUsdPer1M;
    const expectedSingleOutput = (2_400 / 1_000_000) * flashRates.outputUsdPer1M;
    expect(single.inputUsd).toBeCloseTo(expectedSingleInput, 10);
    expect(single.outputUsd).toBeCloseTo(expectedSingleOutput, 10);
    expect(single.totalUsd).toBeCloseTo(expectedSingleInput + expectedSingleOutput, 10);
    expect(single.actualFreeTierUsd).toBe(0);
    expect(single.allModelsMatched).toBe(true);
    expect(single.hasTokenData).toBe(true);

    // Multi-call analysis where follow-up call used a different model
    const multi = estimateAnalysisCostUsd([
      { model: "gemini-3.6-flash", inputTokens: 6_000, outputTokens: 1_000 },
      { model: "gemini-2.5-pro", inputTokens: 4_000, outputTokens: 1_000 },
    ]);
    const expectedMulti =
      (6_000 / 1_000_000) * flashRates.inputUsdPer1M +
      (1_000 / 1_000_000) * flashRates.outputUsdPer1M +
      (4_000 / 1_000_000) * proRates.inputUsdPer1M +
      (1_000 / 1_000_000) * proRates.outputUsdPer1M;
    expect(multi.totalUsd).toBeCloseTo(expectedMulti, 10);
    expect(multi.allModelsMatched).toBe(true);
  });

  it("handles null, undefined, and negative token counts without NaN", () => {
    const empty = estimateAnalysisCostUsd([
      { model: "gemini-3.6-flash", inputTokens: null, outputTokens: undefined },
    ]);
    expect(empty.totalUsd).toBe(0);
    expect(empty.hasTokenData).toBe(false);

    const negative = estimateCallCostUsd({
      model: "gemini-3.6-flash",
      inputTokens: -500,
      outputTokens: 1000,
    });
    expect(negative.inputUsd).toBe(0);
    expect(negative.outputUsd).toBeGreaterThan(0);
  });
});

describe("Phase 8 GeminiLlmClient timing, retry, fallback, and token telemetry", () => {
  const dummySchema = { type: "OBJECT", properties: { ok: { type: "STRING" } } };

  it("records duration, zero retries/fallback, and includes thoughtsTokenCount in outputTokens", async () => {
    const mockFetch = vi.fn().mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 15));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: { parts: [{ text: JSON.stringify({ ok: "yes" }) }] },
              finishReason: "STOP",
            },
          ],
          usageMetadata: {
            promptTokenCount: 1200,
            candidatesTokenCount: 300,
            thoughtsTokenCount: 150,
          },
        }),
      };
    });

    const client = new GeminiLlmClient({
      apiKey: "test-key",
      model: "gemini-3.6-flash",
      fetchFn: mockFetch as unknown as typeof fetch,
    });

    const res = await client.generateJson<{ ok: string }>({
      system: "sys",
      user: "usr",
      jsonSchema: dummySchema,
    });

    expect(res.usage).toEqual({ inputTokens: 1200, outputTokens: 450 });
    expect(res.model).toBe("gemini-3.6-flash");
    expect(res.metrics).toBeDefined();
    expect(res.metrics!.durationMs).toBeGreaterThanOrEqual(10);
    expect(res.metrics!.retryCount).toBe(0);
    expect(res.metrics!.fallbackCount).toBe(0);
    expect(res.metrics!.fallbackUsed).toBe(false);
  });

  it("records retryCount across 429 retries and fallback usage", async () => {
    let primaryCalls = 0;
    let fallbackCalls = 0;

    const mockFetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("gemini-primary")) {
        primaryCalls++;
        return {
          ok: false,
          status: 503,
          headers: new Headers(),
          json: async () => ({ error: { message: "Overloaded", status: "UNAVAILABLE" } }),
        };
      }
      fallbackCalls++;
      if (fallbackCalls === 1) {
        return {
          ok: false,
          status: 429,
          headers: new Headers({ "retry-after": "0" }),
          json: async () => ({ error: { message: "Rate limit", status: "RESOURCE_EXHAUSTED" } }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            { content: { parts: [{ text: JSON.stringify({ ok: "fallback" }) }] }, finishReason: "STOP" },
          ],
          usageMetadata: { promptTokenCount: 500, candidatesTokenCount: 100 },
        }),
      };
    });

    const client = new GeminiLlmClient({
      apiKey: "test-key",
      model: "gemini-primary",
      fallbackModel: "gemini-fallback",
      fetchFn: mockFetch as unknown as typeof fetch,
      initialBackoffMs: 1,
      maxRetries: 2,
    });

    const res = await client.generateJson<{ ok: string }>({
      system: "sys",
      user: "usr",
      jsonSchema: dummySchema,
    });

    // Primary made 3 attempts (2 retries), fallback made 2 attempts (1 retry)
    expect(primaryCalls).toBe(3);
    expect(fallbackCalls).toBe(2);
    expect(res.model).toBe("gemini-fallback");
    expect(res.metrics).toMatchObject({
      retryCount: 3,
      fallbackCount: 1,
      fallbackUsed: true,
      model: "gemini-fallback",
    });
    expect(res.metrics!.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("attaches retry and fallback metrics to thrown LlmError when all attempts fail", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      headers: new Headers(),
      json: async () => ({ error: { message: "Unavailable", status: "UNAVAILABLE" } }),
    });

    const client = new GeminiLlmClient({
      apiKey: "test-key",
      model: "gemini-primary",
      fallbackModel: "gemini-fallback",
      fetchFn: mockFetch as unknown as typeof fetch,
      initialBackoffMs: 1,
      maxRetries: 1,
    });

    let caught: unknown;
    try {
      await client.generateJson({ system: "sys", user: "usr", jsonSchema: dummySchema });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(LlmError);
    const llmErr = caught as LlmError;
    expect(llmErr.code).toBe("llm_unavailable");
    expect(llmErr.metrics).toMatchObject({
      retryCount: 2, // 1 retry on primary + 1 retry on fallback
      fallbackCount: 1,
      fallbackUsed: true,
      model: "gemini-fallback",
    });
  });
});

describe("Phase 8 duration and token recording in extraction, facts, and analyze", () => {
  const docId = "11111111-1111-4111-8111-111111111111";

  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-role-key");
    vi.stubEnv("LLM_MODEL", "gemini-3.6-flash");
    vi.stubEnv("LLM_FALLBACK_MODEL", "gemini-2.5-flash");
    vi.stubEnv("EXTRACT_MAX_PER_HOUR", "100");

    idCounter = 1;
    fakeDb = {
      documents: [{ id: docId, sha256: "abc123sha", status: "extracted" }],
      document_pages: [
        {
          document_id: docId,
          page_number: 1,
          text: "Client shall pay Contractor within forty-five (45) calendar days from invoice receipt.",
        },
        {
          document_id: docId,
          page_number: 2,
          text: "Contractor liability shall be unlimited under this Agreement.",
        },
      ],
      extraction_runs: [],
      clauses: [],
      facts_runs: [],
      playbooks: [],
      findings: [],
    };
  });

  afterEach(() => {
    setLlmClientForTesting(null);
    vi.unstubAllEnvs();
  });

  it("records Gemini call duration, tokens, fallback model, retries, and total analysis wall-clock duration", async () => {
    let callStep = 0;
    const mockLlm: LlmClient = {
      async generateJson<T = unknown>(): Promise<GenerateJsonResult<T>> {
        callStep++;
        await new Promise((r) => setTimeout(r, 12));
        if (callStep === 1) {
          // Stage 1 extract (uses primary model, 1 retry)
          return {
            json: {
              clauses: [
                {
                  clause_type: "payment",
                  quote: "Client shall pay Contractor within forty-five (45) calendar days from invoice receipt.",
                  page_hint: 1,
                  confidence: "high",
                },
                {
                  clause_type: "liability",
                  quote: "Contractor liability shall be unlimited under this Agreement.",
                  page_hint: 2,
                  confidence: "high",
                },
              ],
            } as T,
            usage: { inputTokens: 6000, outputTokens: 1200 },
            model: "gemini-3.6-flash",
            metrics: {
              durationMs: 110,
              retryCount: 1,
              fallbackCount: 0,
              fallbackUsed: false,
              model: "gemini-3.6-flash",
            },
          };
        }
        if (callStep === 2) {
          // Stage 2 facts Call 1 (returns C1 only, used fallback model after 2 retries)
          return {
            json: {
              items: [
                {
                  clause: "[[C1]]",
                  evidence_quote: "within forty-five (45) calendar days from invoice receipt",
                  facts: { days_to_pay: 45, payment_trigger: "invoice_receipt" },
                },
              ],
            } as T,
            usage: { inputTokens: 3200, outputTokens: 900 },
            model: "gemini-2.5-flash",
            metrics: {
              durationMs: 180,
              retryCount: 2,
              fallbackCount: 1,
              fallbackUsed: true,
              model: "gemini-2.5-flash",
            },
          };
        }
        // Stage 2 facts Call 2 (follow-up for C2)
        return {
          json: {
            items: [
              {
                clause: "[[C1]]",
                evidence_quote: "Contractor liability shall be unlimited under this Agreement",
                facts: { contractor_liability: "unlimited" },
              },
            ],
          } as T,
          usage: { inputTokens: 800, outputTokens: 300 },
          model: "gemini-3.6-flash",
          metrics: {
            durationMs: 70,
            retryCount: 0,
            fallbackCount: 0,
            fallbackUsed: false,
            model: "gemini-3.6-flash",
          },
        };
      },
    };

    setLlmClientForTesting(mockLlm);

    // 1. Run extraction
    const extractRes = await extractDocumentClauses(docId);
    expect(extractRes.clauses).toHaveLength(2);
    expect(fakeDb.extraction_runs).toHaveLength(1);
    const extRow = fakeDb.extraction_runs[0];
    expect(extRow.model).toBe("gemini-3.6-flash");
    expect(extRow.input_tokens).toBe(6000);
    expect(extRow.output_tokens).toBe(1200);
    expect(extRow.llm_duration_ms).toBe(110);
    expect(extRow.retry_count).toBe(1);
    expect(extRow.fallback_count).toBe(0);
    expect(extRow.fallback_used).toBe(false);
    expect(extRow.llm_calls).toEqual([
      {
        call: "extract",
        model: "gemini-3.6-flash",
        duration_ms: 110,
        input_tokens: 6000,
        output_tokens: 1200,
        retry_count: 1,
        fallback_used: false,
        ok: true,
      },
    ]);

    // 2. Run analyze route handler (ensureDocumentFacts + rules + replace_document_findings + total_duration_ms)
    const { POST: analyzePost } = await import("@/app/api/documents/[id]/analyze/route");
    const analyzeRes = await analyzePost(
      new NextRequest(`http://localhost:3000/api/documents/${docId}/analyze`, { method: "POST" }),
      { params: Promise.resolve({ id: docId }) },
    );
    expect(analyzeRes.status).toBe(200);
    const analyzeJson = await analyzeRes.json();

    expect(fakeDb.facts_runs).toHaveLength(1);
    const factsRow = fakeDb.facts_runs[0];
    expect(factsRow.status).toBe("succeeded");
    expect(factsRow.model).toBe("gemini-2.5-flash");
    expect(factsRow.input_tokens).toBe(4000); // 3200 + 800
    expect(factsRow.output_tokens).toBe(1200); // 900 + 300
    expect(factsRow.llm_duration_ms).toBe(250); // 180 + 70
    expect(factsRow.retry_count).toBe(2);
    expect(factsRow.fallback_count).toBe(1);
    expect(factsRow.fallback_used).toBe(true);
    expect(factsRow.extract_cached).toBe(false);
    expect(factsRow.findings_saved_at).toBeTruthy();
    expect(typeof factsRow.total_duration_ms).toBe("number");
    expect(factsRow.total_duration_ms as number).toBeGreaterThanOrEqual(20);
    expect(factsRow.llm_calls).toHaveLength(2);

    // Check returned UI metrics (no cost!)
    expect(analyzeJson.analysis_metrics).toMatchObject({
      input_tokens: 10_000, // 6000 + 4000
      output_tokens: 2_400, // 1200 + 1200
      total_tokens: 12_400,
      cached: false,
    });
    expect(analyzeJson.analysis_metrics.duration_ms).toBe(factsRow.total_duration_ms);
    expect(analyzeJson.analysis_metrics.cost).toBeUndefined();
    expect(analyzeJson.analysis_metrics.estimated_cost_usd).toBeUndefined();

    // 3. Re-running analyze hits facts cache, preserves original facts_run telemetry, and keeps facts_run_id linked
    const secondAnalyzeRes = await analyzePost(
      new NextRequest(`http://localhost:3000/api/documents/${docId}/analyze`, { method: "POST" }),
      { params: Promise.resolve({ id: docId }) },
    );
    expect(secondAnalyzeRes.status).toBe(200);
    const secondJson = await secondAnalyzeRes.json();
    expect(secondJson.run.cached).toBe(true);
    expect(secondJson.analysis_metrics).toMatchObject({
      total_tokens: 12_400,
      cached: true,
    });
    expect(fakeDb.facts_runs).toHaveLength(1);
    expect(fakeDb.findings[0].facts_run_id).toBe(factsRow.id);

    // 4. GET /findings returns the exact stored metrics too (for page reloads)
    const { GET: findingsGet } = await import("@/app/api/documents/[id]/findings/route");
    const getFindingsRes = await findingsGet(
      new NextRequest(`http://localhost:3000/api/documents/${docId}/findings`, { method: "GET" }),
      { params: Promise.resolve({ id: docId }) },
    );
    expect(getFindingsRes.status).toBe(200);
    const getFindingsJson = await getFindingsRes.json();
    expect(getFindingsJson.analysis_metrics).toMatchObject({
      duration_ms: factsRow.total_duration_ms,
      input_tokens: 10_000,
      output_tokens: 2_400,
      total_tokens: 12_400,
    });
  });

  it("handles follow-up failure gracefully while still recording failed Call 2 retry/fallback telemetry", async () => {
    fakeDb.extraction_runs.push({
      id: "ext-run-1",
      document_id: docId,
      sha256: "abc123sha",
      prompt_version: "v1",
      model: "gemini-3.6-flash",
      status: "succeeded",
      started_at: new Date().toISOString(),
      finished_at: new Date().toISOString(),
      latency_ms: 1000,
      input_tokens: 2000,
      output_tokens: 500,
      cached_from_run_id: null,
    });
    fakeDb.clauses.push(
      {
        id: "c-1",
        document_id: docId,
        run_id: "ext-run-1",
        clause_type: "payment",
        verbatim_text: "Client shall pay within 45 days.",
        page_number: 1,
        char_start: 0,
        facts_prompt_version: null,
        facts_status: null,
      },
      {
        id: "c-2",
        document_id: docId,
        run_id: "ext-run-1",
        clause_type: "liability",
        verbatim_text: "Liability is unlimited.",
        page_number: 2,
        char_start: 0,
        facts_prompt_version: null,
        facts_status: null,
      },
    );

    let step = 0;
    const partialLlm: LlmClient = {
      async generateJson<T = unknown>(): Promise<GenerateJsonResult<T>> {
        step++;
        if (step === 1) {
          return {
            json: {
              items: [
                {
                  clause: "[[C1]]",
                  evidence_quote: "Client shall pay within 45 days",
                  facts: { days_to_pay: 45 },
                },
              ],
            } as T,
            usage: { inputTokens: 1500, outputTokens: 400 },
            model: "gemini-3.6-flash",
            metrics: { durationMs: 90, retryCount: 0, fallbackCount: 0, fallbackUsed: false },
          };
        }
        throw new LlmError("llm_unavailable", "Upstream 503", 503, {
          durationMs: 220,
          retryCount: 2,
          fallbackCount: 1,
          fallbackUsed: true,
          model: "gemini-2.5-flash",
        });
      },
    };

    const res = await ensureDocumentFacts(docId, { llmClient: partialLlm });
    expect(res.verified_count).toBe(1);
    expect(res.failed_count).toBe(1);

    const factsRow = fakeDb.facts_runs[0];
    expect(factsRow.status).toBe("succeeded");
    expect(factsRow.llm_duration_ms).toBe(310); // 90 + 220
    expect(factsRow.retry_count).toBe(2);
    expect(factsRow.fallback_count).toBe(1);
    expect(factsRow.fallback_used).toBe(true);
    expect(factsRow.llm_calls).toEqual([
      {
        call: "facts_primary",
        model: "gemini-3.6-flash",
        duration_ms: 90,
        input_tokens: 1500,
        output_tokens: 400,
        retry_count: 0,
        fallback_used: false,
        ok: true,
      },
      {
        call: "facts_followup",
        model: "gemini-2.5-flash",
        duration_ms: 220,
        input_tokens: null,
        output_tokens: null,
        retry_count: 2,
        fallback_used: true,
        ok: false,
      },
    ]);
  });

  it("records retry and fallback telemetry when extraction fails with LlmError", async () => {
    setLlmClientForTesting({
      async generateJson() {
        throw new LlmError("llm_rate_limited", "Rate limited", 429, {
          durationMs: 320,
          retryCount: 3,
          fallbackCount: 1,
          fallbackUsed: true,
          model: "gemini-2.5-flash",
        });
      },
    });

    await expect(extractDocumentClauses(docId)).rejects.toThrowError(LlmError);
    expect(fakeDb.extraction_runs).toHaveLength(1);
    expect(fakeDb.extraction_runs[0]).toMatchObject({
      status: "failed",
      error_code: "llm_rate_limited",
      model: "gemini-2.5-flash",
      llm_duration_ms: 320,
      retry_count: 3,
      fallback_count: 1,
      fallback_used: true,
    });
  });
});

describe("Phase 8 wall-clock calculation, UI summary formatting, and FindingsPane rendering", () => {
  it("computes wall-clock from extract start to findings saved for chained runs and active sum for delayed/cached runs", () => {
    // Chained: extract 1000..16000 (15s), 50ms HTTP gap, analyze 16050..39000 -> 38000ms total
    const chained = computeTotalAnalysisDurationMs({
      extractStartedAt: new Date(1_000).toISOString(),
      extractFinishedAt: new Date(16_000).toISOString(),
      extractLatencyMs: 15_000,
      extractCached: false,
      analyzeStartedMs: 16_050,
      findingsSavedMs: 39_000,
    });
    expect(chained).toBe(38_000);

    // Delayed (user waited 5 minutes after manual extract): sums active durations (15s + 22s = 37s)
    const delayed = computeTotalAnalysisDurationMs({
      extractStartedAt: new Date(1_000).toISOString(),
      extractFinishedAt: new Date(16_000).toISOString(),
      extractLatencyMs: 15_000,
      extractCached: false,
      analyzeStartedMs: 316_000,
      findingsSavedMs: 338_000,
    });
    expect(delayed).toBe(37_000);

    // Cached extract: only active analyze duration (0 + 20s)
    const cachedExtract = computeTotalAnalysisDurationMs({
      extractStartedAt: new Date(1_000).toISOString(),
      extractFinishedAt: new Date(1_005).toISOString(),
      extractLatencyMs: 0,
      extractCached: true,
      analyzeStartedMs: 1_010,
      findingsSavedMs: 21_010,
    });
    expect(cachedExtract).toBe(20_000);
  });

  it("builds metrics for fresh, cached-extract, and legacy runs cleanly", () => {
    const metrics = buildAnalysisMetrics(
      { latency_ms: 15_000, input_tokens: 6_000, output_tokens: 1_200, cached_from_run_id: null },
      { total_duration_ms: 38_100, latency_ms: 23_000, input_tokens: 4_200, output_tokens: 1_000, extract_cached: false },
      false,
    );
    expect(metrics).toEqual({
      duration_ms: 38_100,
      input_tokens: 10_200,
      output_tokens: 2_200,
      total_tokens: 12_400,
      cached: false,
    });

    // Legacy row without total_duration_ms falls back to latency_ms sum
    const legacy = buildAnalysisMetrics(
      { latency_ms: 10_000, input_tokens: 3_000, output_tokens: 500 },
      { latency_ms: 12_000, input_tokens: 2_000, output_tokens: 500 },
      false,
    );
    expect(legacy).toEqual({
      duration_ms: 22_000,
      input_tokens: 5_000,
      output_tokens: 1_000,
      total_tokens: 6_000,
      cached: false,
    });

    expect(buildAnalysisMetrics(null, null, false)).toBeNull();
  });

  it("formats analysis summary line in English and Bangla and renders in FindingsPane without cost", () => {
    const sampleMetrics = {
      duration_ms: 38_200,
      input_tokens: 10_000,
      output_tokens: 2_400,
      total_tokens: 12_400,
      cached: false,
    };

    const enText = formatAnalysisSummaryText(sampleMetrics, "en", en.findingsPane.analysisSummary);
    const bnText = formatAnalysisSummaryText(sampleMetrics, "bn", bn.findingsPane.analysisSummary);

    expect(enText).toBe("Analysed in 38 s · 12,400 tokens");
    expect(bnText).toBe("বিশ্লেষণ সম্পন্ন: ৩৮ সেকেন্ড · ১২,৪০০ টোকেন");

    // Sub-second & partial fallbacks
    expect(
      formatAnalysisSummaryText(
        { duration_ms: 350, input_tokens: null, output_tokens: null, total_tokens: null, cached: false },
        "en",
        en.findingsPane.analysisSummary,
      ),
    ).toBe("Analysed in < 1 s");
    expect(
      formatAnalysisSummaryText(
        { duration_ms: 350, input_tokens: null, output_tokens: null, total_tokens: null, cached: false },
        "bn",
        bn.findingsPane.analysisSummary,
      ),
    ).toBe("বিশ্লেষণ সম্পন্ন: ১ সেকেন্ডের কম");

    // Render FindingsPane (zero-findings state and findings state) in both locales
    const renderOpts = {
      documentId: "11111111-1111-4111-8111-111111111111",
      status: "succeeded" as const,
      errorCode: null,
      isStale: false,
      findings: [],
      playbookUsed: "defaults" as const,
      hasClauses: true,
      selectedFindingId: null,
      onSelectFinding: () => {},
      onAnalyze: () => {},
      isAnalyzing: false,
      analysisMetrics: sampleMetrics,
    };

    const enHtml = renderToStaticMarkup(
      React.createElement(FindingsPane, {
        ...renderOpts,
        messages: en.findingsPane as unknown as Messages["findingsPane"],
        locale: "en",
      }),
    );
    expect(enHtml).toContain("Analysed in 38 s · 12,400 tokens");
    expect(enHtml).not.toMatch(/\$|USD|paid-tier/i);

    const bnHtml = renderToStaticMarkup(
      React.createElement(FindingsPane, {
        ...renderOpts,
        messages: bn.findingsPane as unknown as Messages["findingsPane"],
        locale: "bn",
      }),
    );
    expect(bnHtml).toContain("বিশ্লেষণ সম্পন্ন: ৩৮ সেকেন্ড · ১২,৪০০ টোকেন");
    expect(bnHtml).not.toMatch(/\$|USD|paid-tier/i);

    // Also verify Results State (non-empty findings) renders the quiet line near the summary in EN & BN
    const sampleFindingRow = {
      id: "finding-1",
      document_id: "11111111-1111-4111-8111-111111111111",
      extraction_run_id: "22222222-2222-4222-8222-222222222222",
      facts_run_id: "33333333-3333-4333-8333-333333333333",
      rules_version: "v5",
      rule_id: "PAY-1",
      severity: "medium" as const,
      priority: 60,
      params: { playbook_max_days: 30, days_to_pay: 45, clock_starts_at: "invoice_receipt" },
      clause_ids: ["c-1"],
      evidence: [
        {
          clause_id: "c-1",
          page_number: 1,
          char_start: 0,
          char_end: 20,
          quote: "pay within 45 days",
        },
      ],
      lawyer_review: false,
      lawyer_review_reasons: [],
      playbook_snapshot: {},
      created_at: new Date().toISOString(),
    };

    const enResultsHtml = renderToStaticMarkup(
      React.createElement(FindingsPane, {
        ...renderOpts,
        findings: [sampleFindingRow],
        factsSummary: { total_clauses: 2, verified_clauses: 2, no_facts_clauses: 0, failed_clauses: 0 },
        messages: en.findingsPane as unknown as Messages["findingsPane"],
        locale: "en",
      }),
    );
    expect(enResultsHtml).toContain("Analysed in 38 s · 12,400 tokens");
    expect(enResultsHtml).not.toMatch(/\$|USD|paid-tier/i);

    const bnResultsHtml = renderToStaticMarkup(
      React.createElement(FindingsPane, {
        ...renderOpts,
        findings: [sampleFindingRow],
        factsSummary: { total_clauses: 2, verified_clauses: 2, no_facts_clauses: 0, failed_clauses: 0 },
        messages: bn.findingsPane as unknown as Messages["findingsPane"],
        locale: "bn",
      }),
    );
    expect(bnResultsHtml).toContain("বিশ্লেষণ সম্পন্ন: ৩৮ সেকেন্ড · ১২,৪০০ টোকেন");
    expect(bnResultsHtml).not.toMatch(/\$|USD|paid-tier/i);
  });
});

describe("Phase 8 local run-stats aggregation and reporting", () => {
  const pricingDeps = {
    estimateAnalysisCostUsd,
    PRICING_TIER_LABEL,
    PRICING_ESTIMATE_NOTICE,
  };

  it("computes exact medians for empty, odd, and even arrays", () => {
    expect(computeMedian([])).toBeNull();
    expect(computeMedian([30])).toBe(30);
    expect(computeMedian([40, 10, 20])).toBe(20);
    expect(computeMedian([40, 10, 20, 30])).toBe(25);
  });

  it("aggregates count, median/min/max duration, median tokens, and estimated cost across runs", () => {
    const extractionRuns: StoredExtractionRunTelemetry[] = [
      {
        id: "ext-1",
        model: "gemini-3.6-flash",
        status: "succeeded",
        latency_ms: 10_000,
        llm_duration_ms: 9_800,
        input_tokens: 5_000,
        output_tokens: 1_000,
        retry_count: 0,
        fallback_count: 0,
        fallback_used: false,
        cached_from_run_id: null,
        llm_calls: null,
      },
      {
        id: "ext-2",
        model: "gemini-3.6-flash",
        status: "succeeded",
        latency_ms: 15_000,
        llm_duration_ms: 14_500,
        input_tokens: 6_000,
        output_tokens: 1_500,
        retry_count: 1,
        fallback_count: 0,
        fallback_used: false,
        cached_from_run_id: null,
        llm_calls: null,
      },
      {
        id: "ext-3",
        model: "gemini-2.5-flash",
        status: "succeeded",
        latency_ms: 20_000,
        llm_duration_ms: 19_500,
        input_tokens: 8_000,
        output_tokens: 2_000,
        retry_count: 2,
        fallback_count: 1,
        fallback_used: true,
        cached_from_run_id: null,
        llm_calls: null,
      },
      {
        id: "ext-4-cached",
        model: "gemini-3.6-flash",
        status: "succeeded",
        latency_ms: 0,
        llm_duration_ms: 0,
        input_tokens: null,
        output_tokens: null,
        retry_count: 0,
        fallback_count: 0,
        fallback_used: false,
        cached_from_run_id: "ext-1",
        llm_calls: [],
      },
    ];

    const factsRuns: StoredFactsRunTelemetry[] = [
      {
        id: "facts-1",
        extraction_run_id: "ext-1",
        model: "gemini-3.6-flash",
        status: "succeeded",
        latency_ms: 12_000,
        llm_duration_ms: 11_800,
        total_duration_ms: 22_000,
        input_tokens: 3_000,
        output_tokens: 1_000,
        retry_count: 0,
        fallback_count: 0,
        fallback_used: false,
        extract_cached: false,
        llm_calls: null,
      },
      {
        id: "facts-2",
        extraction_run_id: "ext-2",
        model: "gemini-3.6-flash",
        status: "succeeded",
        latency_ms: 23_000,
        llm_duration_ms: 22_000,
        total_duration_ms: 38_000,
        input_tokens: 4_000,
        output_tokens: 900,
        retry_count: 0,
        fallback_count: 0,
        fallback_used: false,
        extract_cached: false,
        llm_calls: null,
      },
      {
        id: "facts-3",
        extraction_run_id: "ext-3",
        model: "gemini-3.6-flash",
        status: "succeeded",
        latency_ms: 30_000,
        llm_duration_ms: 29_000,
        total_duration_ms: 50_000,
        input_tokens: 5_000,
        output_tokens: 1_000,
        retry_count: 1,
        fallback_count: 0,
        fallback_used: false,
        extract_cached: false,
        llm_calls: null,
      },
      {
        id: "facts-4-cached-ext",
        extraction_run_id: "ext-4-cached",
        model: "gemini-3.6-flash",
        status: "succeeded",
        latency_ms: 11_000,
        llm_duration_ms: 10_800,
        total_duration_ms: 11_000,
        input_tokens: 3_000,
        output_tokens: 800,
        retry_count: 0,
        fallback_count: 0,
        fallback_used: false,
        extract_cached: true,
        llm_calls: null,
      },
    ];

    const summary = computeRunStats(factsRuns, extractionRuns, pricingDeps);
    expect(summary.totalSucceededAnalyses).toBe(4);
    expect(summary.fullAnalysesCount).toBe(3);
    expect(summary.cachedExtractCount).toBe(1);
    expect(summary.sampleCount).toBe(3);
    expect(summary.sampleScope).toBe("full");

    // Durations across the 3 full runs: [22000, 38000, 50000]
    expect(summary.durationMs.min).toBe(22_000);
    expect(summary.durationMs.median).toBe(38_000);
    expect(summary.durationMs.max).toBe(50_000);

    // Total tokens across the 3 full runs: [10000, 12400, 16000]
    expect(summary.totalTokens.min).toBe(10_000);
    expect(summary.totalTokens.median).toBe(12_400);
    expect(summary.totalTokens.max).toBe(16_000);

    expect(summary.totalRetries).toBe(4); // (0+0) + (1+0) + (2+1)
    expect(summary.totalFallbacks).toBe(1);
    expect(summary.modelsUsed).toEqual(["gemini-2.5-flash", "gemini-3.6-flash"]);

    const expectedMedianCost = estimateAnalysisCostUsd([
      { model: "gemini-3.6-flash", inputTokens: 6_000, outputTokens: 1_500 },
      { model: "gemini-3.6-flash", inputTokens: 4_000, outputTokens: 900 },
    ]).totalUsd;
    expect(summary.estimatedCostUsd.median).toBeCloseTo(expectedMedianCost, 10);

    const report = formatRunStatsReport(summary);
    expect(report).toContain("Full (non-cached) analyses: 3");
    expect(report).toContain("Cached-extract analyses (excluded from medians): 1");
    expect(report).toContain("equivalent paid-tier estimate");
    expect(report).toContain("estimate, check current Google pricing");
    expect(report).toContain("Actual cost (free tier): $0.00");
  });

  it("formats empty stats cleanly without dividing by zero", () => {
    const empty = computeRunStats([], [], pricingDeps);
    expect(empty.sampleScope).toBe("empty");
    expect(empty.durationMs.median).toBeNull();
    expect(empty.estimatedCostUsd.median).toBeNull();

    const report = formatRunStatsReport(empty);
    expect(report).toContain("Stored analyses: 0");
  });
});
