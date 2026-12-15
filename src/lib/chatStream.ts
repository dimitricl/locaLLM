import type { ConversationSummary } from "../services/conversations";
import type { ChatMessage, Provider } from "../types";

/** Appends streamed text to the trailing assistant message, or starts a new one. */
export function appendAssistantText(messages: ChatMessage[], text: string): ChatMessage[] {
  const last = messages[messages.length - 1];
  if (last?.role === "assistant") {
    return [...messages.slice(0, -1), { ...last, content: last.content + text }];
  }
  return [...messages, { role: "assistant", content: text }];
}

export type EventRoute = "ignore" | "synthesis" | "comparison" | "chat";

/** Which handler owns a streamed event: the judge, a comparison slot, the chat, or nobody. */
export function routeChatEvent(
  requestId: string,
  active: { chat: string; synthesis: string; comparison: ReadonlyMap<string, number> },
): EventRoute {
  if (requestId === active.synthesis && active.synthesis) return "synthesis";
  if (active.comparison.has(requestId)) return "comparison";
  if (requestId === active.chat && active.chat) return "chat";
  return "ignore";
}

/**
 * Conversation row to autosave. An existing (possibly renamed or pinned) conversation keeps
 * its title, tags and creation date; only a new one derives its title from the first question.
 */
export function buildConversationSummary(options: {
  id: string;
  messages: ChatMessage[];
  existing: ConversationSummary | undefined;
  provider: Provider;
  model: string;
  now: string;
}): ConversationSummary {
  const { existing, messages } = options;
  const firstUser = messages.find((item) => item.role === "user");
  return {
    id: options.id,
    title: existing?.title || firstUser?.content.slice(0, 60) || "New conversation",
    provider: options.provider,
    model: options.model,
    pinned: existing?.pinned ?? false,
    tags: existing?.tags ?? [],
    created_at: existing?.created_at ?? options.now,
    updated_at: options.now,
  };
}
