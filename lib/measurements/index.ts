import type { LlmCallMetrics } from "@/lib/llm";
import type { LlmCallRecord } from "@/lib/supabase/types";

export interface AnalysisMetricsDto {
  duration_ms: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  total_tokens: number | null;
  cached: boolean;
}

export interface AnalysisSummaryTemplates {
  full: string;
  durationOnly: string;
  tokensOnly: string;
  secondsFormat: string;
  lessThanOneSecond: string;
}

/**
 * Builds a sanitized, non-sensitive per-call telemetry record for DB persistence.
 * Never includes API keys, prompts, contract text, or personal data.
 */
export function buildLlmCallRecord(params: {
  call: string;
  model: string;
  fallbackDefaultModel?: string;
  fallbackDurationMs: number;
  inputTokens?: number | null;
  outputTokens?: number | null;
  metrics?: LlmCallMetrics;
  ok: boolean;
}): LlmCallRecord {
  const durationMs = Math.max(
    0,
    Math.round(params.metrics?.durationMs ?? params.fallbackDurationMs),
  );
  const retryCount = Math.max(0, Math.round(params.metrics?.retryCount ?? 0));
  const fallbackUsed = Boolean(
    params.metrics?.fallbackUsed ??
      (params.fallbackDefaultModel ? params.model !== params.fallbackDefaultModel : false),
  );

  return {
    call: params.call,
    model: params.model,
    duration_ms: durationMs,
    input_tokens:
      typeof params.inputTokens === "number" && Number.isFinite(params.inputTokens)
        ? params.inputTokens
        : null,
    output_tokens:
      typeof params.outputTokens === "number" && Number.isFinite(params.outputTokens)
        ? params.outputTokens
        : null,
    retry_count: retryCount,
    fallback_used: fallbackUsed,
    ok: params.ok,
  };
}

/**
 * Computes total wall-clock duration in ms from extract start to findings saved (upload excluded).
 * If extraction was cached or ran in an earlier separate session (> 30s idle gap before analyze),
 * sums active stage durations instead of counting idle user reading time.
 */
export function computeTotalAnalysisDurationMs(params: {
  extractStartedAt: string | null | undefined;
  extractFinishedAt: string | null | undefined;
  extractLatencyMs: number | null | undefined;
  extractCached: boolean;
  analyzeStartedMs: number;
  findingsSavedMs: number;
}): number {
  const analyzeStageDurationMs = Math.max(0, params.findingsSavedMs - params.analyzeStartedMs);

  if (!params.extractCached && params.extractStartedAt) {
    const extractStartMs = Date.parse(params.extractStartedAt);
    const extractFinishMs = params.extractFinishedAt
      ? Date.parse(params.extractFinishedAt)
      : Number.isFinite(extractStartMs) && typeof params.extractLatencyMs === "number"
        ? extractStartMs + params.extractLatencyMs
        : Number.NaN;

    if (Number.isFinite(extractStartMs) && Number.isFinite(extractFinishMs)) {
      const idleGapMs = params.analyzeStartedMs - extractFinishMs;
      if (idleGapMs >= -1_000 && idleGapMs <= 30_000) {
        return Math.max(analyzeStageDurationMs, params.findingsSavedMs - extractStartMs);
      }
    }
  }

  return Math.max(0, (params.extractLatencyMs ?? 0) + analyzeStageDurationMs);
}

export interface RunMeasurementSlice {
  latency_ms?: number | null;
  total_duration_ms?: number | null;
  input_tokens?: number | null;
  output_tokens?: number | null;
  cached_from_run_id?: string | null;
  extract_cached?: boolean | null;
}

/**
 * Combines Stage 1 (extraction_runs) and Stage 2+3 (facts_runs) telemetry into UI-safe metrics.
 * Cost is intentionally excluded from this DTO.
 */
export function buildAnalysisMetrics(
  extractionRun: RunMeasurementSlice | null | undefined,
  factsRun: RunMeasurementSlice | null | undefined,
  cached: boolean,
): AnalysisMetricsDto | null {
  if (!factsRun) {
    return null;
  }

  const extractCached = Boolean(factsRun.extract_cached ?? extractionRun?.cached_from_run_id);

  let durationMs: number | null = null;
  if (typeof factsRun.total_duration_ms === "number" && Number.isFinite(factsRun.total_duration_ms)) {
    durationMs = Math.max(0, factsRun.total_duration_ms);
  } else if (
    typeof factsRun.latency_ms === "number" ||
    typeof extractionRun?.latency_ms === "number"
  ) {
    const extractPart = extractCached ? 0 : (extractionRun?.latency_ms ?? 0);
    const factsPart = factsRun.latency_ms ?? 0;
    durationMs = Math.max(0, extractPart + factsPart);
  }

  const extIn = extractCached ? null : (extractionRun?.input_tokens ?? null);
  const factsIn = factsRun.input_tokens ?? null;
  const inputTokens =
    extIn !== null || factsIn !== null ? (extIn ?? 0) + (factsIn ?? 0) : null;

  const extOut = extractCached ? null : (extractionRun?.output_tokens ?? null);
  const factsOut = factsRun.output_tokens ?? null;
  const outputTokens =
    extOut !== null || factsOut !== null ? (extOut ?? 0) + (factsOut ?? 0) : null;

  const totalTokens =
    inputTokens !== null || outputTokens !== null
      ? (inputTokens ?? 0) + (outputTokens ?? 0)
      : null;

  return {
    duration_ms: durationMs,
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    total_tokens: totalTokens,
    cached,
  };
}

function formatLocaleNumber(value: number, locale: "en" | "bn"): string {
  const intlLocale = locale === "bn" ? "bn-BD" : "en-US";
  return new Intl.NumberFormat(intlLocale).format(value);
}

/**
 * Formats the quiet analysis summary line (duration & tokens only; never cost) in EN or BN.
 */
export function formatAnalysisSummaryText(
  metrics: AnalysisMetricsDto | null | undefined,
  locale: "en" | "bn",
  templates: AnalysisSummaryTemplates,
): string | null {
  if (!metrics) {
    return null;
  }

  let durationText: string | null = null;
  if (
    typeof metrics.duration_ms === "number" &&
    Number.isFinite(metrics.duration_ms) &&
    metrics.duration_ms >= 0
  ) {
    const roundedSeconds = Math.round(metrics.duration_ms / 1000);
    durationText =
      roundedSeconds < 1
        ? templates.lessThanOneSecond
        : templates.secondsFormat.replace(
            "{seconds}",
            formatLocaleNumber(roundedSeconds, locale),
          );
  }

  let tokensText: string | null = null;
  if (
    typeof metrics.total_tokens === "number" &&
    Number.isFinite(metrics.total_tokens) &&
    metrics.total_tokens >= 0
  ) {
    tokensText = formatLocaleNumber(Math.round(metrics.total_tokens), locale);
  }

  if (durationText && tokensText) {
    return templates.full
      .replace("{duration}", durationText)
      .replace("{tokens}", tokensText);
  }
  if (durationText) {
    return templates.durationOnly.replace("{duration}", durationText);
  }
  if (tokensText) {
    return templates.tokensOnly.replace("{tokens}", tokensText);
  }
  return null;
}
