/**
 * Model pricing configuration (USD per 1,000,000 tokens).
 *
 * IMPORTANT: "estimate, check current Google pricing"
 * These rates are PLACEHOLDER values for computing an "equivalent paid-tier estimate".
 * Chukti AI currently runs on Google Gemini's free tier, so actual incurred API cost is $0.
 *
 * TODO: Verify and replace every placeholder rate below with current Google Gemini
 * paid-tier pricing (https://ai.google.dev/pricing) before citing figures in a pitch.
 */

export const PRICING_TIER_LABEL = "equivalent paid-tier estimate" as const;
export const PRICING_ESTIMATE_NOTICE = "estimate, check current Google pricing" as const;

export interface ModelTokenPricing {
  /** Placeholder USD per 1,000,000 input (prompt) tokens — TODO: verify current Google pricing. */
  inputUsdPer1M: number;
  /** Placeholder USD per 1,000,000 output (candidate + thinking) tokens — TODO: verify current Google pricing. */
  outputUsdPer1M: number;
  /** Always true until placeholder rates are verified against current Google pricing. */
  isPlaceholderEstimate: true;
}

/**
 * Placeholder USD rates per 1M tokens by Gemini model ID.
 * TODO: Verify current Google Gemini paid-tier pricing for each model used in production.
 */
export const MODEL_PRICING_USD_PER_1M: Record<string, ModelTokenPricing> = {
  // TODO: verify current Google pricing (placeholder estimate)
  "gemini-3.6-flash": {
    inputUsdPer1M: 0.1,
    outputUsdPer1M: 0.4,
    isPlaceholderEstimate: true,
  },
  // TODO: verify current Google pricing (placeholder estimate)
  "gemini-2.5-flash": {
    inputUsdPer1M: 0.1,
    outputUsdPer1M: 0.4,
    isPlaceholderEstimate: true,
  },
  // TODO: verify current Google pricing (placeholder estimate)
  "gemini-2.5-flash-lite": {
    inputUsdPer1M: 0.1,
    outputUsdPer1M: 0.4,
    isPlaceholderEstimate: true,
  },
  // TODO: verify current Google pricing (placeholder estimate)
  "gemini-2.5-pro": {
    inputUsdPer1M: 1.0,
    outputUsdPer1M: 4.0,
    isPlaceholderEstimate: true,
  },
  // TODO: verify current Google pricing (placeholder estimate)
  "gemini-2.0-flash": {
    inputUsdPer1M: 0.1,
    outputUsdPer1M: 0.4,
    isPlaceholderEstimate: true,
  },
};

/**
 * Fallback placeholder rate if a run records an unlisted model ID.
 * TODO: Add explicit entries in MODEL_PRICING_USD_PER_1M and verify pricing.
 */
export const DEFAULT_PLACEHOLDER_PRICING: ModelTokenPricing = {
  inputUsdPer1M: 0.1,
  outputUsdPer1M: 0.4,
  isPlaceholderEstimate: true,
};

export interface ResolvedModelPricing {
  model: string;
  pricing: ModelTokenPricing;
  matchedModel: boolean;
}

export interface CallTokenUsageForCost {
  model: string;
  inputTokens?: number | null;
  outputTokens?: number | null;
}

export interface EstimatedCostBreakdown {
  /** Equivalent paid-tier estimate in USD (actual free-tier cost is $0). */
  totalUsd: number;
  inputUsd: number;
  outputUsd: number;
  actualFreeTierUsd: 0;
  label: typeof PRICING_TIER_LABEL;
  notice: typeof PRICING_ESTIMATE_NOTICE;
  allModelsMatched: boolean;
  hasTokenData: boolean;
}

function normalizeModelId(model: string): string {
  return model.trim().replace(/^models\//i, "").toLowerCase();
}

function sanitizeTokenCount(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return value;
}

/**
 * Resolves placeholder USD-per-1M rates for a given model name.
 */
export function getModelPricing(model: string): ResolvedModelPricing {
  const normalized = normalizeModelId(model);
  if (normalized && Object.prototype.hasOwnProperty.call(MODEL_PRICING_USD_PER_1M, normalized)) {
    return {
      model: normalized,
      pricing: MODEL_PRICING_USD_PER_1M[normalized],
      matchedModel: true,
    };
  }
  return {
    model: normalized || "unknown",
    pricing: DEFAULT_PLACEHOLDER_PRICING,
    matchedModel: false,
  };
}

/**
 * Estimates equivalent paid-tier cost in USD for a single Gemini call.
 */
export function estimateCallCostUsd(call: CallTokenUsageForCost): EstimatedCostBreakdown {
  return estimateAnalysisCostUsd([call]);
}

/**
 * Estimates equivalent paid-tier cost in USD across all Gemini calls in an analysis.
 */
export function estimateAnalysisCostUsd(
  calls: readonly CallTokenUsageForCost[],
): EstimatedCostBreakdown {
  let inputUsd = 0;
  let outputUsd = 0;
  let allModelsMatched = true;
  let hasTokenData = false;

  for (const call of calls) {
    const resolved = getModelPricing(call.model);
    if (!resolved.matchedModel) {
      allModelsMatched = false;
    }

    if (
      (typeof call.inputTokens === "number" && Number.isFinite(call.inputTokens)) ||
      (typeof call.outputTokens === "number" && Number.isFinite(call.outputTokens))
    ) {
      hasTokenData = true;
    }

    const inputTokens = sanitizeTokenCount(call.inputTokens);
    const outputTokens = sanitizeTokenCount(call.outputTokens);

    inputUsd += (inputTokens / 1_000_000) * resolved.pricing.inputUsdPer1M;
    outputUsd += (outputTokens / 1_000_000) * resolved.pricing.outputUsdPer1M;
  }

  return {
    totalUsd: inputUsd + outputUsd,
    inputUsd,
    outputUsd,
    actualFreeTierUsd: 0,
    label: PRICING_TIER_LABEL,
    notice: PRICING_ESTIMATE_NOTICE,
    allModelsMatched,
    hasTokenData,
  };
}
