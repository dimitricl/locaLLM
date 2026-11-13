export type ComparisonScore = {
  accuracy: number;
  lengthRelevance: number;
  sources: number;
  hallucinationRisk: number;
};

export type ParsedComparison = {
  synthesis: string;
  scores: ComparisonScore[] | null;
  error?: string;
};

const clampScore = (value: unknown) => {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? Math.min(10, Math.max(0, number)) : null;
};

/**
 * Judges occasionally wrap JSON in markdown fences or add a short preamble.
 * Keep the original text as the free-form synthesis when no usable JSON exists.
 */
export function parseComparisonJudgeResponse(raw: string): ParsedComparison {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const candidates = [cleaned];
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) candidates.push(cleaned.slice(start, end + 1));

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as Record<string, unknown>;
      const synthesis =
        typeof parsed.synthesis === "string"
          ? parsed.synthesis
          : typeof parsed.conclusion === "string"
            ? parsed.conclusion
            : typeof parsed.summary === "string"
              ? parsed.summary
              : "";
      const scoreValue = parsed.scores ?? parsed.evaluations ?? parsed.score;
      const scoreEntries = Array.isArray(scoreValue)
        ? scoreValue
        : scoreValue && typeof scoreValue === "object"
          ? Object.values(scoreValue).every((value) => value && typeof value === "object")
            ? Object.values(scoreValue)
            : [scoreValue]
          : [];
      const scores = scoreEntries.map((entry) => {
        if (!entry || typeof entry !== "object") return null;
        const source = entry as Record<string, unknown>;
        const accuracy = clampScore(source.accuracy);
        const lengthRelevance = clampScore(
          source.length_relevance ?? source.lengthRelevance ?? source.relevance,
        );
        const sources = clampScore(source.sources ?? source.source_quality);
        const hallucinationRisk = clampScore(source.hallucination_risk ?? source.hallucinationRisk);
        return accuracy === null ||
          lengthRelevance === null ||
          sources === null ||
          hallucinationRisk === null
          ? null
          : { accuracy, lengthRelevance, sources, hallucinationRisk };
      });
      if (scores.length !== 2 || scores.some((score) => score === null)) continue;
      return {
        synthesis,
        scores: scores as ComparisonScore[],
      };
    } catch {
      // Try the extracted object, then fall back to the original response.
    }
  }

  return {
    synthesis: raw,
    scores: null,
    error: "Le juge n’a pas renvoyé un JSON de scoring valide ; la synthèse libre est conservée.",
  };
}
