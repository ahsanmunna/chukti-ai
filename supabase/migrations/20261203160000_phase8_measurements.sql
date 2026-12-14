-- Chukti AI — Phase 8: Measurements (timing, Gemini call telemetry, retries/fallbacks)
-- Purely additive nullable columns on existing run tables; no edits to prior migrations or data loss.

-- 1. Add Gemini call duration and retry/fallback telemetry to public.extraction_runs
alter table public.extraction_runs
  add column if not exists llm_duration_ms integer check (llm_duration_ms is null or llm_duration_ms >= 0),
  add column if not exists retry_count integer check (retry_count is null or retry_count >= 0),
  add column if not exists fallback_count integer check (fallback_count is null or fallback_count >= 0),
  add column if not exists fallback_used boolean,
  add column if not exists llm_calls jsonb;

comment on column public.extraction_runs.llm_duration_ms is
  'Wall-clock duration in ms of the Stage 1 Gemini generateJson call (including retries/fallback).';
comment on column public.extraction_runs.llm_calls is
  'Non-sensitive per-Gemini-call metadata array ({call, model, duration_ms, input_tokens, output_tokens, retry_count, fallback_used, ok}). Never store API keys, contract text, or PII.';

-- 2. Add Gemini call telemetry and whole-analysis wall-clock timing to public.facts_runs
alter table public.facts_runs
  add column if not exists llm_duration_ms integer check (llm_duration_ms is null or llm_duration_ms >= 0),
  add column if not exists retry_count integer check (retry_count is null or retry_count >= 0),
  add column if not exists fallback_count integer check (fallback_count is null or fallback_count >= 0),
  add column if not exists fallback_used boolean,
  add column if not exists llm_calls jsonb,
  add column if not exists findings_saved_at timestamptz,
  add column if not exists total_duration_ms integer check (total_duration_ms is null or total_duration_ms >= 0),
  add column if not exists extract_cached boolean;

comment on column public.facts_runs.llm_duration_ms is
  'Total wall-clock duration in ms across Stage 2 Gemini generateJson call(s).';
comment on column public.facts_runs.total_duration_ms is
  'Total wall-clock duration in ms for the whole analysis (upload excluded; from extract start to findings saved).';
comment on column public.facts_runs.llm_calls is
  'Non-sensitive per-Gemini-call metadata array ({call, model, duration_ms, input_tokens, output_tokens, retry_count, fallback_used, ok}). Never store API keys, contract text, or PII.';

create index if not exists idx_facts_runs_extraction_run_id
  on public.facts_runs(extraction_run_id);
