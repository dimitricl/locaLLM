import { invoke } from "@tauri-apps/api/core";

export type GenerationMetric = {
  provider: string;
  model: string;
  eval_count: number | null;
  eval_duration_ns: number | null;
  prompt_eval_count: number | null;
  prompt_eval_duration_ns: number | null;
  recorded_at: string;
};

export function recordGenerationMetric(metric: GenerationMetric): Promise<void> {
  return invoke("record_generation_metric", { metric });
}

export function getGenerationMetrics(
  provider?: string,
  model?: string,
): Promise<GenerationMetric[]> {
  return invoke("generation_metrics", { provider, model });
}
