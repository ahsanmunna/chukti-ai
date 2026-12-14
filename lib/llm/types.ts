export type LlmErrorCode =
  | "llm_not_configured"
  | "llm_rate_limited"
  | "llm_unavailable"
  | "llm_invalid_output"
  | "llm_blocked"
  | "llm_bad_request";

export interface LlmCallMetrics {
  durationMs: number;
  retryCount: number;
  fallbackCount: number;
  fallbackUsed: boolean;
  model?: string;
}

export class LlmError extends Error {
  readonly code: LlmErrorCode;
  readonly status?: number;
  readonly metrics?: LlmCallMetrics;

  constructor(
    code: LlmErrorCode,
    message: string,
    status?: number,
    metrics?: LlmCallMetrics,
  ) {
    super(message);
    this.name = "LlmError";
    this.code = code;
    this.status = status;
    this.metrics = metrics;
  }
}

export interface GenerateJsonOptions {
  system: string;
  user: string;
  jsonSchema: Record<string, unknown>;
  maxOutputTokens?: number;
}

export interface GenerateJsonResult<T = unknown> {
  json: T;
  usage: {
    inputTokens?: number;
    outputTokens?: number;
  };
  model: string;
  metrics?: LlmCallMetrics;
}

export interface LlmClient {
  generateJson<T = unknown>(options: GenerateJsonOptions): Promise<GenerateJsonResult<T>>;
}
