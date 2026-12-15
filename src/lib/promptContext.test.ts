import { describe, expect, it } from "vitest";
import { buildRetrievalQuery, contextCharBudget, toProviderMessages } from "./promptContext";

describe("toProviderMessages", () => {
  it("attaches context to the last user message only, before the question", () => {
    const sent = toProviderMessages([
      { role: "user", content: "q1", context: "OLD" },
      { role: "assistant", content: "a1" },
      { role: "user", content: "q2", context: "NEW" },
    ]);
    expect(sent[0].content).toBe("q1");
    expect(sent[2].content).toBe("NEW\n\nQuestion : q2");
  });

  it("forwards images and omits the key when there are none", () => {
    const sent = toProviderMessages([
      { role: "user", content: "voir", images: ["AAA"] },
      { role: "assistant", content: "ok" },
    ]);
    expect(sent[0].images).toEqual(["AAA"]);
    expect("images" in sent[1]).toBe(false);
  });

  it("leaves messages without context untouched", () => {
    expect(toProviderMessages([{ role: "user", content: "hi" }])).toEqual([
      { role: "user", content: "hi" },
    ]);
  });
});

describe("contextCharBudget", () => {
  const base = { maxTokens: 1024, historyChars: 0, questionChars: 100, extraChars: 0 };
  it("shrinks with a small window and grows with a large one", () => {
    expect(contextCharBudget({ ...base, contextLength: 4096 })).toBeLessThan(12_000);
    expect(contextCharBudget({ ...base, contextLength: 16_384 })).toBeGreaterThan(12_000);
  });
  it("accounts for history and keeps a floor", () => {
    expect(contextCharBudget({ ...base, contextLength: 4096, historyChars: 100_000 })).toBe(1500);
  });
});

describe("buildRetrievalQuery", () => {
  const history = [
    { role: "user" as const, content: "Quelles sont les compétences du CV ?" },
    { role: "assistant" as const, content: "Python, C." },
  ];
  it("keeps a self-contained question", () => {
    const question = "Quelles études Dimitri a-t-il faites pendant sa formation initiale ?";
    expect(buildRetrievalQuery(question, history)).toBe(question);
  });
  it("prepends the previous question to a short follow-up", () => {
    expect(buildRetrievalQuery("et en SQL ?", history)).toContain("compétences du CV");
  });
  it("works without history", () => {
    expect(buildRetrievalQuery("et en SQL ?", [])).toBe("et en SQL ?");
  });
});
