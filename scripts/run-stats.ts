/**
 * Read-only local measurements report across stored Chukti AI analysis runs.
 * Invoked via: npm run stats
 * (node --env-file=.env.local scripts/run-stats.ts)
 *
 * Local use only — never expose as a public API endpoint.
 * Never prints API keys, Supabase credentials, contract text, or personal data.
 */

import path from "node:path";
import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";
import type * as PricingModule from "../lib/llm/pricing";

export interface StoredCallRecord {
  call?: string;
  model?: string;
  duration_ms?: number | null;
  input_tokens?: number | null;
  output_tokens?: number | null;
  retry_count?: number | null;
  fallback_used?: boolean | null;
  ok?: boolean;
}

export interface StoredExtractionRunTelemetry {
  id: string;
  model: string;
  status: string;
  latency_ms: number | null;
  llm_duration_ms: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  retry_count: number | null;
  fallback_count: number | null;
  fallback_used: boolean | null;
  cached_from_run_id: string | null;
  llm_calls: unknown;
}

export interface StoredFactsRunTelemetry {
  id: string;
  extraction_run_id: string;
  model: string;
  status: string;
  latency_ms: number | null;
  llm_duration_ms: number | null;
  total_duration_ms: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  retry_count: number | null;
  fallback_count: number | null;
  fallback_used: boolean | null;
  extract_cached: boolean | null;
  llm_calls: unknown;
}

export interface NumericRangeStats {
  median: number | null;
  min: number | null;
  max: number | null;
  mean: number | null;
}

export interface RunStatsSummary {
  totalSucceededAnalyses: number;
  fullAnalysesCount: number;
  cachedExtractCount: number;
  sampleCount: number;
  sampleScope: "full" | "cached_only" | "empty";
  durationMs: NumericRangeStats;
  inputTokens: NumericRangeStats;
  outputTokens: NumericRangeStats;
  totalTokens: NumericRangeStats;
  estimatedCostUsd: NumericRangeStats;
  totalRetries: number;
  totalFallbacks: number;
  modelsUsed: string[];
  allModelsMatchedPricing: boolean;
  pricingLabel: string;
  pricingNotice: string;
}

export async function loadPricingModule(): Promise<typeof PricingModule> {
  try {
    return await import("../lib/llm/pricing");
  } catch {
    const fileUrl = pathToFileURL(
      path.resolve(import.meta.dirname, "../lib/llm/pricing.ts"),
    ).href;
    return (await import(fileUrl)) as typeof PricingModule;
  }
}

export function computeMedian(values: readonly number[]): number | null {
  const clean = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (clean.length === 0) {
    return null;
  }
  const mid = Math.floor(clean.length / 2);
  if (clean.length % 2 === 1) {
    return clean[mid];
  }
  return (clean[mid - 1] + clean[mid]) / 2;
}

function summarizeNumbers(values: readonly number[]): NumericRangeStats {
  const clean = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (clean.length === 0) {
    return { median: null, min: null, max: null, mean: null };
  }
  const sum = clean.reduce((acc, v) => acc + v, 0);
  return {
    median: computeMedian(clean),
    min: clean[0],
    max: clean[clean.length - 1],
    mean: sum / clean.length,
  };
}

function extractCallsForPricing(
  rawCalls: unknown,
  fallbackModel: string,
  fallbackInputTokens: number | null,
  fallbackOutputTokens: number | null,
): PricingModule.CallTokenUsageForCost[] {
  if (Array.isArray(rawCalls) && rawCalls.length > 0) {
    const parsed: PricingModule.CallTokenUsageForCost[] = [];
    for (const item of rawCalls) {
      if (item && typeof item === "object") {
        const record = item as StoredCallRecord;
        if (typeof record.model === "string" && record.model.trim().length > 0) {
          parsed.push({
            model: record.model,
            inputTokens: record.input_tokens ?? null,
            outputTokens: record.output_tokens ?? null,
          });
        }
      }
    }
    if (parsed.length > 0) {
      return parsed;
    }
  }

  return [
    {
      model: fallbackModel,
      inputTokens: fallbackInputTokens,
      outputTokens: fallbackOutputTokens,
    },
  ];
}

export function computeRunStats(
  factsRuns: readonly StoredFactsRunTelemetry[],
  extractionRuns: readonly StoredExtractionRunTelemetry[],
  pricing: Pick<
    typeof PricingModule,
    "estimateAnalysisCostUsd" | "PRICING_TIER_LABEL" | "PRICING_ESTIMATE_NOTICE"
  >,
): RunStatsSummary {
  const extractionById = new Map<string, StoredExtractionRunTelemetry>(
    extractionRuns.map((run) => [run.id, run]),
  );

  const succeededFacts = factsRuns.filter((r) => r.status === "succeeded");

  interface ComputedRow {
    isExtractCached: boolean;
    durationMs: number | null;
    inputTokens: number | null;
    outputTokens: number | null;
    totalTokens: number | null;
    estimatedCostUsd: number | null;
    allModelsMatched: boolean;
    retries: number;
    fallbacks: number;
    models: string[];
  }

  const rows: ComputedRow[] = succeededFacts.map((factsRun) => {
    const extRun = extractionById.get(factsRun.extraction_run_id);
    const isExtractCached = Boolean(
      factsRun.extract_cached || extRun?.cached_from_run_id,
    );

    let durationMs: number | null = null;
    if (
      typeof factsRun.total_duration_ms === "number" &&
      Number.isFinite(factsRun.total_duration_ms)
    ) {
      durationMs = Math.max(0, factsRun.total_duration_ms);
    } else if (
      typeof factsRun.latency_ms === "number" ||
      typeof extRun?.latency_ms === "number"
    ) {
      const extLatency = isExtractCached ? 0 : (extRun?.latency_ms ?? 0);
      const factsLatency = factsRun.latency_ms ?? 0;
      durationMs = Math.max(0, extLatency + factsLatency);
    }

    const extIn = isExtractCached ? null : (extRun?.input_tokens ?? null);
    const factsIn = factsRun.input_tokens ?? null;
    const inputTokens =
      extIn !== null || factsIn !== null ? (extIn ?? 0) + (factsIn ?? 0) : null;

    const extOut = isExtractCached ? null : (extRun?.output_tokens ?? null);
    const factsOut = factsRun.output_tokens ?? null;
    const outputTokens =
      extOut !== null || factsOut !== null ? (extOut ?? 0) + (factsOut ?? 0) : null;

    const totalTokens =
      inputTokens !== null || outputTokens !== null
        ? (inputTokens ?? 0) + (outputTokens ?? 0)
        : null;

    const callsForCost: PricingModule.CallTokenUsageForCost[] = [];
    if (extRun && !isExtractCached) {
      callsForCost.push(
        ...extractCallsForPricing(
          extRun.llm_calls,
          extRun.model,
          extRun.input_tokens,
          extRun.output_tokens,
        ),
      );
    }
    callsForCost.push(
      ...extractCallsForPricing(
        factsRun.llm_calls,
        factsRun.model,
        factsRun.input_tokens,
        factsRun.output_tokens,
      ),
    );

    const costBreakdown = pricing.estimateAnalysisCostUsd(callsForCost);
    const retries =
      (isExtractCached ? 0 : (extRun?.retry_count ?? 0)) + (factsRun.retry_count ?? 0);
    const fallbacks =
      (isExtractCached ? 0 : (extRun?.fallback_count ?? 0)) +
      (factsRun.fallback_count ?? 0);

    const models = Array.from(
      new Set(callsForCost.map((c) => c.model).filter((m) => m.trim().length > 0)),
    );

    return {
      isExtractCached,
      durationMs,
      inputTokens,
      outputTokens,
      totalTokens,
      estimatedCostUsd: costBreakdown.hasTokenData ? costBreakdown.totalUsd : null,
      allModelsMatched: costBreakdown.allModelsMatched,
      retries,
      fallbacks,
      models,
    };
  });

  const fullRows = rows.filter((r) => !r.isExtractCached);
  const cachedRows = rows.filter((r) => r.isExtractCached);
  const sample = fullRows.length > 0 ? fullRows : cachedRows;
  const sampleScope: RunStatsSummary["sampleScope"] =
    fullRows.length > 0 ? "full" : cachedRows.length > 0 ? "cached_only" : "empty";

  const modelsSet = new Set<string>();
  let totalRetries = 0;
  let totalFallbacks = 0;
  let allModelsMatchedPricing = true;

  const durations: number[] = [];
  const inTokens: number[] = [];
  const outTokens: number[] = [];
  const totTokens: number[] = [];
  const costs: number[] = [];

  for (const row of sample) {
    if (row.durationMs !== null) durations.push(row.durationMs);
    if (row.inputTokens !== null) inTokens.push(row.inputTokens);
    if (row.outputTokens !== null) outTokens.push(row.outputTokens);
    if (row.totalTokens !== null) totTokens.push(row.totalTokens);
    if (row.estimatedCostUsd !== null) costs.push(row.estimatedCostUsd);
    if (!row.allModelsMatched) allModelsMatchedPricing = false;
    totalRetries += row.retries;
    totalFallbacks += row.fallbacks;
    for (const m of row.models) modelsSet.add(m);
  }

  return {
    totalSucceededAnalyses: rows.length,
    fullAnalysesCount: fullRows.length,
    cachedExtractCount: cachedRows.length,
    sampleCount: sample.length,
    sampleScope,
    durationMs: summarizeNumbers(durations),
    inputTokens: summarizeNumbers(inTokens),
    outputTokens: summarizeNumbers(outTokens),
    totalTokens: summarizeNumbers(totTokens),
    estimatedCostUsd: summarizeNumbers(costs),
    totalRetries,
    totalFallbacks,
    modelsUsed: Array.from(modelsSet).sort(),
    allModelsMatchedPricing,
    pricingLabel: pricing.PRICING_TIER_LABEL,
    pricingNotice: pricing.PRICING_ESTIMATE_NOTICE,
  };
}

function formatDuration(ms: number | null): string {
  if (ms === null) return "N/A";
  return `${(ms / 1000).toFixed(1)}s (${Math.round(ms)} ms)`;
}

function formatInt(value: number | null): string {
  if (value === null) return "N/A";
  return Math.round(value).toLocaleString("en-US");
}

function formatUsd(value: number | null): string {
  if (value === null) return "N/A";
  return `$${value.toFixed(4)}`;
}

export function formatRunStatsReport(stats: RunStatsSummary): string {
  if (stats.sampleScope === "empty") {
    return [
      "Chukti AI — Analysis Measurements",
      "---------------------------------",
      "Stored analyses: 0",
      "No completed analysis runs found yet.",
    ].join("\n");
  }

  const lines: string[] = [
    "Chukti AI — Analysis Measurements",
    "---------------------------------",
    `Stored analyses (total succeeded): ${stats.totalSucceededAnalyses}`,
    stats.sampleScope === "full"
      ? `Full (non-cached) analyses: ${stats.fullAnalysesCount}`
      : `Cached-extract analyses (no full non-cached runs found): ${stats.cachedExtractCount}`,
  ];

  if (stats.sampleScope === "full" && stats.cachedExtractCount > 0) {
    lines.push(
      `Cached-extract analyses (excluded from medians): ${stats.cachedExtractCount}`,
    );
  }

  lines.push(
    `Duration (extract -> findings): median ${formatDuration(stats.durationMs.median)} | min ${formatDuration(stats.durationMs.min)} | max ${formatDuration(stats.durationMs.max)}`,
    `Tokens per analysis: median ${formatInt(stats.totalTokens.median)} total (input: ${formatInt(stats.inputTokens.median)}, output: ${formatInt(stats.outputTokens.median)}) | min ${formatInt(stats.totalTokens.min)} | max ${formatInt(stats.totalTokens.max)}`,
    `Retries / fallbacks: ${stats.totalRetries} retries, ${stats.totalFallbacks} fallbacks`,
    `Models used: ${stats.modelsUsed.length > 0 ? stats.modelsUsed.join(", ") : "N/A"}`,
    `Actual cost (free tier): $0.00`,
    `Estimated cost per analysis (${stats.pricingLabel}): median ${formatUsd(stats.estimatedCostUsd.median)} | min ${formatUsd(stats.estimatedCostUsd.min)} | max ${formatUsd(stats.estimatedCostUsd.max)} | avg ${formatUsd(stats.estimatedCostUsd.mean)}`,
    `Note: ${stats.pricingNotice} (placeholder rates in lib/llm/pricing.ts).`,
  );

  if (!stats.allModelsMatchedPricing) {
    lines.push(
      "Warning: One or more models used fallback placeholder pricing; add exact model entries in lib/llm/pricing.ts.",
    );
  }

  return lines.join("\n");
}

export async function runStatsCli(): Promise<number> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!supabaseUrl || !serviceRoleKey) {
    console.error(
      "Error: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set (e.g. via .env.local).",
    );
    return 1;
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  const [factsRes, extractionRes, pricing] = await Promise.all([
    supabase
      .from("facts_runs")
      .select(
        "id, extraction_run_id, model, status, latency_ms, llm_duration_ms, total_duration_ms, input_tokens, output_tokens, retry_count, fallback_count, fallback_used, extract_cached, llm_calls",
      )
      .eq("status", "succeeded")
      .order("started_at", { ascending: false }),
    supabase
      .from("extraction_runs")
      .select(
        "id, model, status, latency_ms, llm_duration_ms, input_tokens, output_tokens, retry_count, fallback_count, fallback_used, cached_from_run_id, llm_calls",
      )
      .eq("status", "succeeded")
      .order("started_at", { ascending: false }),
    loadPricingModule(),
  ]);

  if (factsRes.error) {
    console.error(`Error: Failed to query facts_runs (${factsRes.error.message}).`);
    return 1;
  }
  if (extractionRes.error) {
    console.error(
      `Error: Failed to query extraction_runs (${extractionRes.error.message}).`,
    );
    return 1;
  }

  const stats = computeRunStats(
    (factsRes.data ?? []) as StoredFactsRunTelemetry[],
    (extractionRes.data ?? []) as StoredExtractionRunTelemetry[],
    pricing,
  );

  console.log(formatRunStatsReport(stats));
  return 0;
}

const isDirectCli = process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/run-stats.ts");
if (isDirectCli) {
  void runStatsCli().then((code) => {
    process.exit(code);
  });
}
