import type { GenerationOptions } from "./mlx";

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
  // The closing quote is optional: a judge cut off by the token limit leaves the synthesis open.
  const synthesisMatch = text.match(
    /"(?:synthesis|conclusion|summary)"\s*:\s*"((?:[^"\\]|\\.)*)"?/,
  );
  let synthesis = synthesisMatch?.[1] ?? "";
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
  if (!complete) return synthesisMatch ? { synthesis, scores: null, error: SCORING_ERROR } : null;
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

/**
 * Judge prompt. Scores come BEFORE the synthesis so a rambling small model cannot run out of
 * tokens before emitting them, and the question is included so accuracy can be judged at all.
 * Model names are left out (anonymous "Réponse 1/2") to avoid brand bias.
 */
export function buildJudgePrompt(question: string, first: string, second: string): string {
  const schema =
    '{"scores":[{"accuracy":0,"length_relevance":0,"sources":0,"hallucination_risk":0},{"accuracy":0,"length_relevance":0,"sources":0,"hallucination_risk":0}],"synthesis":"..."}';
  return `Tu es un juge impartial. Voici une question et deux réponses. Évalue chaque réponse par rapport à la question.
Réponds UNIQUEMENT avec un objet JSON valide, sans markdown ni texte autour, exactement de cette forme (scores d'abord, synthèse en dernier) :
${schema}
Les deux réponses viennent de deux modèles différents : une réponse qui parle de sa propre identité (nom, créateur) n'est pas fausse pour autant ; ne la pénalise que si elle contredit un fait vérifiable.
Règles : "scores" contient exactement deux objets, dans l'ordre Réponse 1 puis Réponse 2. Chaque score est un ENTIER de 0 à 10 (pas de décimale, pas d'échelle 0-1). accuracy = exactitude factuelle (10 = tout est exact). length_relevance = longueur et pertinence par rapport à la question. sources = qualité et présence des sources (0 si aucune n'est citée). hallucination_risk = risque d'affirmations inventées (10 = risque élevé). "synthesis" = 2 phrases maximum, en français, sur la meilleure réponse et pourquoi.

Question :
${question}

Réponse 1 :
${first}

Réponse 2 :
${second}`;
}

const SCORE_SCHEMA = {
  type: "object",
  properties: {
    accuracy: { type: "integer", minimum: 0, maximum: 10 },
    length_relevance: { type: "integer", minimum: 0, maximum: 10 },
    sources: { type: "integer", minimum: 0, maximum: 10 },
    hallucination_risk: { type: "integer", minimum: 0, maximum: 10 },
  },
  required: ["accuracy", "length_relevance", "sources", "hallucination_risk"],
};

/** Ollama structured-output schema; property order keeps scores before the synthesis. */
export const JUDGE_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    scores: { type: "array", items: SCORE_SCHEMA, minItems: 2, maxItems: 2 },
    synthesis: { type: "string" },
  },
  required: ["scores", "synthesis"],
};

/** Judge sampling: ignore the user's chat system prompt/seed/thinking and leave room for the JSON. */
export function judgeOptions<T extends GenerationOptions>(base: T): T {
  return {
    ...base,
    system_prompt: "",
    temperature: 0.1,
    seed: undefined,
    enable_thinking: false,
    response_schema: JUDGE_RESPONSE_SCHEMA,
    max_tokens: Math.max(base.max_tokens ?? 0, 1200),
  };
}

const TINY_MODEL = /(^|[^\d.])(0?\.\d+|[12](\.\d+)?)b\b/i;

/** Warnings shown next to the judge picker. The size check is a name heuristic (e.g. "1.7b"). */
export function judgeWarnings(judgeLabel: string, contestantLabels: string[]): string[] {
  const warnings: string[] = [];
  if (contestantLabels.includes(judgeLabel))
    warnings.push("Le juge est l'un des deux modèles comparés : son verdict risque d'être biaisé.");
  if (TINY_MODEL.test(judgeLabel))
    warnings.push(
      "Ce modèle semble faire 2 milliards de paramètres ou moins : les scores seront peu fiables. Préférez un modèle de 4B ou plus.",
    );
  return warnings;
}
