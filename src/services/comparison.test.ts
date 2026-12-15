import type { GenerationOptions } from "./mlx";
import { describe, expect, it } from "vitest";
import {
  buildJudgePrompt,
  judgeOptions,
  judgeWarnings,
  parseComparisonJudgeResponse,
  JUDGE_RESPONSE_SCHEMA,
} from "./comparison";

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

  it("salvages almost-JSON from small judges (stringified scores, stray bracket)", () => {
    const raw =
      '{ "synthesis": "Réponses identiques et correctes.", "scores": [ "{"accuracy": 9, "length_relevance": 8, "sources": 0, "hallucination_risk": 1}", "{"accuracy": 7, "length_relevance": 8, "sources": 0, "hallucination_risk": 2}" ] } ]';
    const result = parseComparisonJudgeResponse(raw);
    expect(result.error).toBeUndefined();
    expect(result.synthesis).toBe("Réponses identiques et correctes.");
    expect(result.scores).toEqual([
      { accuracy: 9, lengthRelevance: 8, sources: 0, hallucinationRisk: 1 },
      { accuracy: 7, lengthRelevance: 8, sources: 0, hallucinationRisk: 2 },
    ]);
  });

  it("keeps only the synthesis text when scores cannot be recovered", () => {
    const result = parseComparisonJudgeResponse('{ "synthesis": "Texte seul", "scores": [oops');
    expect(result.synthesis).toBe("Texte seul");
    expect(result.scores).toBeNull();
    expect(result.error).toBeTruthy();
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

describe("judge prompt and options", () => {
  it("includes the question, anonymous answers, and asks for scores before the synthesis", () => {
    const prompt = buildJudgePrompt("Capitale de l'Australie ?", "Canberra", "Sydney");
    expect(prompt).toContain("Question :\nCapitale de l'Australie ?");
    expect(prompt).toContain("Réponse 1 :\nCanberra");
    expect(prompt).toContain("Réponse 2 :\nSydney");
    expect(prompt.indexOf('"scores"')).toBeLessThan(prompt.indexOf('"synthesis"'));
  });

  it("ignores the chat system prompt, thinking and seed, and keeps room for the JSON", () => {
    const options = judgeOptions<GenerationOptions>({
      system_prompt: "Réponds en pirate",
      temperature: 1.2,
      max_tokens: 300,
      enable_thinking: true,
      seed: 7,
      top_p: 0.5,
    });
    expect(options).toMatchObject({ system_prompt: "", temperature: 0.1, enable_thinking: false });
    expect(options.seed).toBeUndefined();
    expect(options.max_tokens).toBe(1200);
    expect(options.top_p).toBe(0.5);
    expect(options.response_schema).toBe(JUDGE_RESPONSE_SCHEMA);
    expect(judgeOptions({ max_tokens: 4000 }).max_tokens).toBe(4000);
  });
});

describe("scores-first judge output", () => {
  it("keeps the scores when the synthesis is cut off by the token limit", () => {
    const raw =
      '{"scores":[{"accuracy":9,"length_relevance":8,"sources":0,"hallucination_risk":1},{"accuracy":2,"length_relevance":6,"sources":0,"hallucination_risk":8}],"synthesis":"La réponse 1 est exacte, la';
    const result = parseComparisonJudgeResponse(raw);
    expect(result.scores).toHaveLength(2);
    expect(result.scores?.[0].accuracy).toBe(9);
    expect(result.synthesis).toContain("La réponse 1 est exacte");
  });

  it("keeps the scores when the judge leaves a trailing comma (seen with lfm3:1.7b)", () => {
    const raw =
      '{\n "scores": [\n {"accuracy": 10, "length_relevance": 7, "sources": 0, "hallucination_risk": 0},\n {"accuracy": 0, "length_relevance": 6, "sources": 0, "hallucination_risk": 9},\n ],\n "synthesis": "ok"\n}';
    const result = parseComparisonJudgeResponse(raw);
    expect(result.error).toBeUndefined();
    expect(result.scores?.[1].hallucinationRisk).toBe(9);
  });

  it("reports an error and keeps the raw text when no scores can be recovered (misspelled key)", () => {
    const raw =
      '{"scores":[{"accuracy":0,"length_relevance":4,"sources":0,"hallucination_risk":0},{"accuracy":0,"length_relevance":3,"sources":0,"hallucation_risk":0}],"synthesis":"Texte libre."}';
    const result = parseComparisonJudgeResponse(raw);
    expect(result.scores).toBeNull();
    expect(result.synthesis).toBe("Texte libre.");
    expect(result.error).toBeTruthy();
  });
});

describe("judgeWarnings", () => {
  const contestants = ["ollama · lfm3:1.7b", "ollama · gemma3:1b"];
  it("warns when the judge is a contestant and when it looks tiny", () => {
    expect(judgeWarnings("ollama · lfm3:1.7b", contestants)).toHaveLength(2);
    expect(judgeWarnings("ollama · gemma3:1b", contestants)).toHaveLength(2);
  });
  it("is quiet for a distinct, larger judge", () => {
    expect(judgeWarnings("ollama · gemma3:12b", contestants)).toEqual([]);
    expect(judgeWarnings("ollama · qwen3:4b-instruct", contestants)).toEqual([]);
    expect(judgeWarnings("ollama · qwen3:8b", contestants)).toEqual([]);
  });
  it("includes the identity note in the prompt", () => {
    expect(buildJudgePrompt("q", "a", "b")).toContain("propre identité");
  });
});
