import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { startMlxChat, type GenerationOptions } from "../services/mlx";
import { startOllamaChat } from "../services/ollama";
import { startOpenAiChat } from "../services/openai";
import { buildJudgePrompt, judgeOptions, type ComparisonScore } from "../services/comparison";
import type { Provider, ProviderConfig } from "../types";

interface UseComparisonParams {
  selectedProvider: Provider;
  selectedModel: string;
  config: ProviderConfig;
  generationOptions: GenerationOptions;
  generating: boolean;
  setGenerating: Dispatch<SetStateAction<boolean>>;
  /** Shared with the chat flow: id of the request currently being streamed. */
  requestIdRef: MutableRefObject<string>;
}

export function useComparison({
  selectedProvider,
  selectedModel,
  config,
  generationOptions,
  generating,
  setGenerating,
  requestIdRef,
}: UseComparisonParams) {
  const [comparisonMode, setComparisonMode] = useState(false);
  const [comparisonProvider, setComparisonProvider] = useState<Provider>("mlx");
  const [comparisonModel, setComparisonModel] = useState("");
  const [comparisonResults, setComparisonResults] = useState<
    Array<{ label: string; content: string }>
  >([]);
  const [judgeProvider, setJudgeProvider] = useState<Provider>(selectedProvider);
  const [judgeModel, setJudgeModel] = useState("");
  const [synthesis, setSynthesis] = useState("");
  const [comparisonScores, setComparisonScores] = useState<ComparisonScore[] | null>(null);
  const [synthesisError, setSynthesisError] = useState("");
  const comparisonRequestsRef = useRef(new Map<string, number>());
  const synthesisRequestRef = useRef("");
  const synthesisBufferRef = useRef("");
  const autoScoredComparisonRef = useRef("");
  // Raw question of the current comparison (set by the chat flow), given to the judge.
  const comparisonQuestionRef = useRef("");

  async function synthesizeComparison() {
    const model = judgeModel || (judgeProvider === selectedProvider ? selectedModel : "");
    if (comparisonResults.length !== 2 || !model || generating) return;
    const requestId = crypto.randomUUID();
    const prompt = buildJudgePrompt(
      comparisonQuestionRef.current || "(question non disponible)",
      comparisonResults[0].content,
      comparisonResults[1].content,
    );
    const options = judgeOptions(generationOptions);
    synthesisRequestRef.current = requestId;
    requestIdRef.current = requestId;
    comparisonRequestsRef.current.clear();
    setSynthesis("");
    setComparisonScores(null);
    setSynthesisError("");
    synthesisBufferRef.current = "";
    setGenerating(true);
    try {
      if (judgeProvider === "ollama")
        await startOllamaChat(
          model,
          [{ role: "user", content: prompt }],
          requestId,
          config.ollamaUrl,
          options,
        );
      else if (judgeProvider === "mlx")
        await startMlxChat(
          model,
          [{ role: "user", content: prompt }],
          requestId,
          config.mlxUrl,
          options,
        );
      else
        await startOpenAiChat(
          model,
          [{ role: "user", content: prompt }],
          requestId,
          config.openaiUrl,
          config.openaiKey,
          options,
        );
    } catch (error) {
      setSynthesis(`Error: ${String(error)}`);
      setGenerating(false);
      synthesisRequestRef.current = "";
    }
  }

  // Always points at the latest closure so the auto-scoring effect needn't depend on it.
  const synthesizeComparisonRef = useRef(synthesizeComparison);
  useEffect(() => {
    synthesizeComparisonRef.current = synthesizeComparison;
  });

  // Score a completed comparison automatically, while keeping the button below
  // available for retrying after a judge/provider error.
  useEffect(() => {
    if (
      comparisonResults.length !== 2 ||
      generating ||
      synthesis ||
      comparisonResults.some(
        (result) => !result.content.trim() || result.content.startsWith("Error:"),
      )
    )
      return;
    const judge = judgeModel || (judgeProvider === selectedProvider ? selectedModel : "");
    if (!judge) return;
    const comparisonKey = comparisonResults
      .map((result) => `${result.label}\n${result.content}`)
      .join("\n---\n");
    if (autoScoredComparisonRef.current === comparisonKey) return;
    autoScoredComparisonRef.current = comparisonKey;
    void synthesizeComparisonRef.current();
  }, [
    comparisonResults,
    generating,
    synthesis,
    judgeModel,
    judgeProvider,
    selectedModel,
    selectedProvider,
  ]);

  return {
    comparisonMode,
    setComparisonMode,
    comparisonProvider,
    setComparisonProvider,
    comparisonModel,
    setComparisonModel,
    comparisonResults,
    setComparisonResults,
    judgeProvider,
    setJudgeProvider,
    judgeModel,
    setJudgeModel,
    synthesis,
    setSynthesis,
    comparisonScores,
    setComparisonScores,
    synthesisError,
    setSynthesisError,
    comparisonRequestsRef,
    synthesisRequestRef,
    synthesisBufferRef,
    autoScoredComparisonRef,
    comparisonQuestionRef,
    synthesizeComparison,
    synthesizeComparisonRef,
  };
}
