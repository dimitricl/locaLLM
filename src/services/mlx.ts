import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export type MlxStatus = {
  available: boolean;
  server_models: Array<{ id: string; owned_by: string | null }>;
  cached_models: string[];
  error: string | null;
};

export type GenerationOptions = {
  system_prompt?: string;
  temperature?: number;
  max_tokens?: number;
  top_p?: number;
  presence_penalty?: number;
  frequency_penalty?: number;
  seed?: number;
  context_length?: number;
  enable_thinking?: boolean;
  /** JSON schema for structured output (Ollama only; other providers ignore it). */
  response_schema?: Record<string, unknown>;
};

export function getMlxStatus(baseUrl?: string): Promise<MlxStatus> {
  return invoke<MlxStatus>("mlx_status", { baseUrl });
}

export type MlxChatEvent = {
  request_id: string;
  content: string;
  reasoning: string;
  done: boolean;
  error: string | null;
};

export function startMlxChat(
  model: string,
  messages: Array<{ role: string; content: string }>,
  requestId: string,
  baseUrl?: string,
  options?: GenerationOptions,
): Promise<void> {
  return invoke("mlx_chat", { model, messages, requestId, baseUrl, options });
}

export function listenToMlxChat(handler: (event: MlxChatEvent) => void): Promise<UnlistenFn> {
  return listen<MlxChatEvent>("mlx://chat", (event) => handler(event.payload));
}
