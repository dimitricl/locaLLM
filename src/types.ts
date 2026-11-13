import type { GenerationPresetConfig } from "./services/generationPresets";

export type View = "chat" | "settings";
export type Provider = "ollama" | "mlx" | "openai";
export type ProviderConfig = {
  ollamaUrl: string;
  mlxUrl: string;
  openaiUrl: string;
  openaiKey: string;
};
export type GenerationConfig = GenerationPresetConfig;
export type Theme = "dark" | "light" | "system";

export type ChatMessage = { role: "user" | "assistant"; content: string };
export type GenerationMetrics = {
  eval_count: number | null;
  eval_duration_ns: number | null;
  prompt_eval_count: number | null;
  prompt_eval_duration_ns: number | null;
};
