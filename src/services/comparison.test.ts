import { describe, expect, it } from "vitest";
import { parseComparisonJudgeResponse } from "./comparison";

const entry = (accuracy: number) => ({
  accuracy,
  length_relevance: 7,
  sources: 5,
  hallucination_risk: 2,
});

describe("parseComparisonJudgeResponse", () => {
  it("parses plain JSON with two scores", () => {
    const result = parseComparisonJudgeResponse(
      JSON.stringify({ synthesis: "ok", scores: [entry(8), entry(6)] }),
    );
    expect(result.error).toBeUndefined();
    expect(result.synthesis).toBe("ok");
    expect(result.scores).toEqual([
      { accuracy: 8, lengthRelevance: 7, sources: 5, hallucinationRisk: 2 },
      { accuracy: 6, lengthRelevance: 7, sources: 5, hallucinationRisk: 2 },
    ]);
  });

  it("strips markdown fences and preambles", () => {
    const json = JSON.stringify({ conclusion: "fine", scores: [entry(1), entry(2)] });
    expect(parseComparisonJudgeResponse("```json\n" + json + "\n```").synthesis).toBe("fine");
    expect(parseComparisonJudgeResponse("Voici: " + json + " merci").scores).toHaveLength(2);
  });

  it("clamps scores to 0..10", () => {
    const result = parseComparisonJudgeResponse(JSON.stringify({ scores: [entry(99), entry(-5)] }));
    expect(result.scores?.[0].accuracy).toBe(10);
    expect(result.scores?.[1].accuracy).toBe(0);
  });

  it("falls back to raw text with an error when JSON is unusable", () => {
    const result = parseComparisonJudgeResponse("pas de json");
    expect(result.scores).toBeNull();
    expect(result.synthesis).toBe("pas de json");
    expect(result.error).toBeTruthy();
  });

  it("rejects a wrong number of scores", () => {
    const result = parseComparisonJudgeResponse(JSON.stringify({ scores: [entry(5)] }));
    expect(result.scores).toBeNull();
  });
});
