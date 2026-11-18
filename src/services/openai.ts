import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { GenerationOptions } from "./mlx";

export type OpenAiStatus = {
  available: boolean;
  models: Array<{
    id: string;
    owned_by: string | null;
    parameters?: number | null;
    context_length?: number | null;
    memory_bytes?: number | null;
  }>;
  error: string | null;
};

export function getOpenAiStatus(baseUrl?: string, apiKey?: string): Promise<OpenAiStatus> {
  return invoke<OpenAiStatus>("openai_status", { baseUrl, apiKey });
}

export function startOpenAiChat(
  model: string,
  messages: Array<{ role: string; content: string }>,
  requestId: string,
  baseUrl?: string,
  apiKey?: string,
  options?: GenerationOptions,
): Promise<void> {
  return invoke("openai_chat", { model, messages, requestId, baseUrl, apiKey, options });
}

export function listenToOpenAiChat(
  handler: (event: {
    request_id: string;
    content: string;
    reasoning?: string;
    done: boolean;
    error: string | null;
  }) => void,
): Promise<UnlistenFn> {
  return listen("openai://chat", (event) =>
    handler(
      event.payload as {
        request_id: string;
        content: string;
        reasoning?: string;
        done: boolean;
        error: string | null;
      },
    ),
  );
}
