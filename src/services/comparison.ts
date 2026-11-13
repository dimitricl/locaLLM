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

  return (
    salvageMalformedJudgeResponse(cleaned) ?? {
      synthesis: raw,
      scores: null,
      error: SCORING_ERROR,
    }
  );
}

const SCORING_ERROR =
  "Le juge n’a pas renvoyé un JSON de scoring valide ; la synthèse libre est conservée.";

const numbersFor = (text: string, key: string) =>
  [...text.matchAll(new RegExp(`"${key}"\\s*:\\s*(-?\\d+(?:\\.\\d+)?)`, "g"))].map((match) =>
    Number(match[1]),
  );

/**
 * Small judges sometimes emit almost-JSON (stringified score objects, stray brackets).
 * Recover the synthesis text and, when each metric appears exactly twice, the scores.
 */
function salvageMalformedJudgeResponse(text: string): ParsedComparison | null {
  const synthesisMatch = text.match(/"(?:synthesis|conclusion|summary)"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (!synthesisMatch) return null;
  let synthesis = synthesisMatch[1];
  try {
    synthesis = JSON.parse(`"${synthesis}"`) as string;
  } catch {
    // Keep the raw captured text.
  }
  const accuracy = numbersFor(text, "accuracy");
  const lengthRelevance = numbersFor(text, "length_relevance");
  const sources = numbersFor(text, "sources");
  const hallucinationRisk = numbersFor(text, "hallucination_risk");
  const complete = [accuracy, lengthRelevance, sources, hallucinationRisk].every(
    (values) => values.length === 2,
  );
  if (!complete) return { synthesis, scores: null, error: SCORING_ERROR };
  return {
    synthesis,
    scores: [0, 1].map((index) => ({
      accuracy: clampScore(accuracy[index]) as number,
      lengthRelevance: clampScore(lengthRelevance[index]) as number,
      sources: clampScore(sources[index]) as number,
      hallucinationRisk: clampScore(hallucinationRisk[index]) as number,
    })),
  };
}
