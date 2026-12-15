import { describe, expect, it } from "vitest";
import { appendAssistantText, buildConversationSummary, routeChatEvent } from "./chatStream";

describe("appendAssistantText", () => {
  it("extends the trailing assistant message without mutating the input", () => {
    const input = [
      { role: "user" as const, content: "q" },
      { role: "assistant" as const, content: "ab" },
    ];
    const output = appendAssistantText(input, "cd");
    expect(output[1].content).toBe("abcd");
    expect(input[1].content).toBe("ab");
  });
  it("starts a new assistant message after a user message", () => {
    expect(appendAssistantText([{ role: "user", content: "q" }], "hi")).toEqual([
      { role: "user", content: "q" },
      { role: "assistant", content: "hi" },
    ]);
  });
});

describe("routeChatEvent", () => {
  const active = { chat: "c1", synthesis: "s1", comparison: new Map([["k1", 0]]) };
  it("routes each request id to its owner", () => {
    expect(routeChatEvent("s1", active)).toBe("synthesis");
    expect(routeChatEvent("k1", active)).toBe("comparison");
    expect(routeChatEvent("c1", active)).toBe("chat");
  });
  it("ignores stale ids and empty active ids", () => {
    expect(routeChatEvent("old", active)).toBe("ignore");
    expect(routeChatEvent("", { chat: "", synthesis: "", comparison: new Map() })).toBe("ignore");
  });
});

describe("buildConversationSummary", () => {
  const base = {
    id: "id",
    messages: [{ role: "user" as const, content: "x".repeat(100) }],
    provider: "ollama" as const,
    model: "m",
    now: "2026-01-02T00:00:00Z",
  };
  it("derives a bounded title for a new conversation", () => {
    const summary = buildConversationSummary({ ...base, existing: undefined });
    expect(summary.title).toHaveLength(60);
    expect(summary.created_at).toBe(base.now);
    expect(summary.pinned).toBe(false);
  });
  it("keeps title, tags, pin and creation date of an existing conversation", () => {
    const summary = buildConversationSummary({
      ...base,
      existing: {
        id: "id",
        title: "Renamed",
        provider: "ollama",
        model: "m",
        pinned: true,
        tags: ["a"],
        created_at: "2025-01-01T00:00:00Z",
        updated_at: "2025-01-01T00:00:00Z",
      },
    });
    expect(summary).toMatchObject({
      title: "Renamed",
      pinned: true,
      tags: ["a"],
      created_at: "2025-01-01T00:00:00Z",
      updated_at: base.now,
    });
  });
});
