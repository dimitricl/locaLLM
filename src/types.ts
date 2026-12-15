import type { GenerationPresetConfig } from "./services/generationPresets";

export type View = "chat" | "settings";
export type Provider = "ollama" | "mlx" | "openai";
export type ProviderConfig = {
  ollamaUrl: string;
  mlxUrl: string;
  openaiUrl: string;
  openaiKey: string;
  /** Ollama embedding model for document search; empty = built-in default. */
  embeddingModel?: string;
};
export type GenerationConfig = GenerationPresetConfig;

export type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  /** Retrieved document/web context for this turn; sent to the model, never displayed or saved. */
  context?: string;
  /** Base64 images attached to this turn (vision models, Ollama only); not saved. */
  images?: string[];
};
export type GenerationMetrics = {
  eval_count: number | null;
  eval_duration_ns: number | null;
  prompt_eval_count: number | null;
  prompt_eval_duration_ns: number | null;
};
