import type { ChatMessage } from "../types";

/** Rough chars-per-token ratio for French/English text (conservative, not a tokenizer). */
const CHARS_PER_TOKEN = 3;
const MIN_CONTEXT_CHARS = 1500;

/**
 * Messages as sent to a provider: the retrieved document/web context is attached only to the
 * LAST user message (before the question, which small models follow better) and never repeated
 * from older turns, so history does not bloat the context window.
 */
export function toProviderMessages(
  messages: ChatMessage[],
): Array<{ role: string; content: string; images?: string[] }> {
  const lastUser = messages.map((item) => item.role).lastIndexOf("user");
  return messages.map((item, index) => ({
    role: item.role,
    ...(item.images?.length ? { images: item.images } : {}),
    content:
      index === lastUser && item.context
        ? `${item.context}\n\nQuestion : ${item.content}`
        : item.content,
  }));
}

/**
 * Characters of retrieved context that still fit in the model window next to the history, the
 * question and the room reserved for the answer. Never below a small floor.
 */
export function contextCharBudget(options: {
  contextLength: number;
  maxTokens: number;
  historyChars: number;
  questionChars: number;
  extraChars: number;
}): number {
  const answerTokens = options.maxTokens > 0 ? options.maxTokens : 1024;
  const windowChars = (options.contextLength - answerTokens) * CHARS_PER_TOKEN;
  const free = windowChars - options.historyChars - options.questionChars - options.extraChars;
  return Math.max(MIN_CONTEXT_CHARS, free - 600);
}

const FOLLOW_UP_START =
  /^(et|mais|donc|alors|ça|ca|cela|ce|cet|cette|ces|il|elle|ils|elles|y|en|aussi|pourquoi|comment|combien|quand|où|ou|and|also|why|how|what about|it|that|this)\b/i;

/**
 * Query used to search the documents. A short or pronoun-led follow-up ("et en 2023 ?") means
 * nothing alone, so the previous user question is prepended; a self-contained question is kept.
 */
export function buildRetrievalQuery(question: string, history: ChatMessage[]): string {
  const trimmed = question.trim();
  const previous = [...history].reverse().find((item) => item.role === "user");
  if (!previous) return trimmed;
  const followUp = trimmed.length < 40 || FOLLOW_UP_START.test(trimmed);
  return followUp ? `${previous.content.trim().slice(0, 300)} ${trimmed}` : trimmed;
}
