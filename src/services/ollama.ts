import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { GenerationOptions } from "./mlx";

export type OllamaModel = {
  name: string;
  size: number;
  parameter_size: string | null;
  quantization: string | null;
};

export type OllamaStatus = {
  available: boolean;
  models: OllamaModel[];
  loaded_models: string[];
  memory_bytes: number | null;
  error: string | null;
};

export function getOllamaStatus(baseUrl?: string): Promise<OllamaStatus> {
  return invoke<OllamaStatus>("ollama_status", { baseUrl });
}

export type OllamaChatEvent = {
  request_id: string;
  content: string;
  done: boolean;
  error: string | null;
  metrics?: {
    eval_count: number | null;
    eval_duration_ns: number | null;
    prompt_eval_count: number | null;
    prompt_eval_duration_ns: number | null;
  };
};

export function startOllamaChat(
  model: string,
  messages: Array<{ role: string; content: string; images?: string[] }>,
  requestId: string,
  baseUrl?: string,
  options?: GenerationOptions,
): Promise<void> {
  return invoke("ollama_chat", { model, messages, requestId, baseUrl, options });
}

export function stopOllamaGeneration(): Promise<void> {
  return invoke("stop_ollama_generation");
}

export function stopGeneration(): Promise<void> {
  return invoke("stop_generation");
}

export function listenToOllamaChat(handler: (event: OllamaChatEvent) => void): Promise<UnlistenFn> {
  return listen<OllamaChatEvent>("ollama://chat", (event) => handler(event.payload));
}

export type OllamaPullEvent = {
  model: string;
  status: string;
  completed: number | null;
  total: number | null;
  done: boolean;
  error: string | null;
};

export function pullOllamaModel(model: string, baseUrl?: string): Promise<void> {
  return invoke("ollama_pull", { model, baseUrl });
}

export function listenToOllamaPull(handler: (event: OllamaPullEvent) => void): Promise<UnlistenFn> {
  return listen<OllamaPullEvent>("ollama://pull", (event) => handler(event.payload));
}
