import { useEffect, useRef, useState } from "react";
import { getGenerationMetrics, type GenerationMetric } from "../services/metrics";
import { stopGeneration } from "../services/ollama";
import type { SearchResult } from "../services/web";
import { useChat } from "./useChat";
import { useComparison } from "./useComparison";
import { useConversations } from "./useConversations";
import { useDocuments } from "./useDocuments";
import { useGenerationSettings } from "./useGenerationSettings";
import { useLocalTools } from "./useLocalTools";
import { useProviders } from "./useProviders";
import type { View, Theme, ChatMessage, GenerationMetrics } from "../types";

export function useAppController() {
  const [view, setView] = useState<View>("chat");
  const [theme, setTheme] = useState<Theme>(
    () => (localStorage.getItem("locallm-theme") as Theme | null) ?? "dark",
  );
  const [message, setMessage] = useState("");
  const {
    ollama,
    setOllama,
    mlx,
    setMlx,
    openai,
    setOpenai,
    selectedProvider,
    setSelectedProvider,
    selectedModel,
    setSelectedModel,
    config,
    setConfig,
    provider,
    availableModels,
  } = useProviders();
  const {
    generationConfig,
    setGenerationConfig,
    generationPresets,
    setGenerationPresets,
    selectedPresetId,
    setSelectedPresetId,
    presetName,
    setPresetName,
    generationOptions,
    applyPreset,
    matchingPresets,
    applySavedPreset,
    saveAsGenerationPreset,
    removeSelectedGenerationPreset,
  } = useGenerationSettings(selectedProvider, selectedModel);
  const {
    dragActive,
    setDragActive,
    documents,
    setDocuments,
    selectedDocumentIds,
    setSelectedDocumentIds,
    documentError,
    setDocumentError,
    documentNotice,
    setDocumentNotice,
    addDroppedFiles,
    handleDocumentImport,
    handleDocumentDelete,
  } = useDocuments(setMessage, config.ollamaUrl);
  const {
    localTools,
    setLocalTools,
    selectedFiles,
    setSelectedFiles,
    toolCommand,
    setToolCommand,
    toolOutput,
    setToolOutput,
    toolError,
    setToolError,
    handleChooseLocalFile,
    handleReadLocalFile,
    handleRunLocalCommand,
  } = useLocalTools();
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [reasoning, setReasoning] = useState("");
  const [metrics, setMetrics] = useState<GenerationMetrics | null>(null);
  const [metricHistory, setMetricHistory] = useState<GenerationMetric[]>([]);
  const [generating, setGenerating] = useState(false);
  const requestIdRef = useRef("");
  const {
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
  } = useComparison({
    selectedProvider,
    selectedModel,
    config,
    generationOptions,
    generating,
    setGenerating,
    requestIdRef,
  });
  const {
    conversationSearch,
    setConversationSearch,
    conversations,
    setConversations,
    conversationId,
    setConversationId,
    conversationsRef,
    openConversation,
    removeConversation,
    renameCurrentConversation,
    togglePinned,
    editConversationTags,
    exportConversation,
    visibleConversations,
  } = useConversations({
    chatMessages,
    setChatMessages,
    selectedProvider,
    setSelectedProvider,
    selectedModel,
    setSelectedModel,
    generating,
    onConversationOpened: () => {
      setReasoning("");
      setComparisonResults([]);
      setSynthesis("");
      setComparisonScores(null);
      setSynthesisError("");
      setView("chat");
    },
  });
  const messageInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        messageInputRef.current?.focus();
      }
      if (event.key === "Escape" && generating) {
        void stopGeneration();
        setGenerating(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [generating]);

  useEffect(() => {
    if (selectedProvider && selectedModel)
      void getGenerationMetrics(selectedProvider, selectedModel)
        .then(setMetricHistory)
        .catch(() => setMetricHistory([]));
  }, [selectedProvider, selectedModel, metrics]);

  useEffect(() => {
    const root = document.documentElement;
    const applyTheme = () => {
      const isDark =
        theme === "dark" ||
        (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
      root.dataset.theme = isDark ? "dark" : "light";
    };
    applyTheme();
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", applyTheme);
    return () => media.removeEventListener("change", applyTheme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem("locallm-theme", theme);
  }, [theme]);

  useEffect(() => {
    const textarea = messageInputRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    const maxHeight = 180;
    textarea.style.height = `${Math.min(textarea.scrollHeight, maxHeight)}px`;
    textarea.style.overflowY = textarea.scrollHeight > maxHeight ? "auto" : "hidden";
  }, [message]);

  const { requestMetricsRef, sendMessage, editUserMessage, regenerateLastAssistant } = useChat({
    message,
    setMessage,
    messageInputRef,
    chatMessages,
    setChatMessages,
    setReasoning,
    setMetrics,
    setSearchResults,
    generating,
    setGenerating,
    requestIdRef,
    setDocumentError,
    setDocumentNotice,
    selectedDocumentIds,
    config,
    generationConfig,
    generationOptions,
    selectedProvider,
    selectedModel,
    comparisonMode,
    comparisonProvider,
    comparisonModel,
    setComparisonResults,
    setSynthesis,
    setComparisonScores,
    setSynthesisError,
    comparisonRequestsRef,
    synthesisRequestRef,
    synthesisBufferRef,
    autoScoredComparisonRef,
    comparisonQuestionRef,
  });

  useEffect(() => {
    const matching = generationPresets.find(
      (preset) => preset.provider === selectedProvider && preset.model === selectedModel,
    );
    setSelectedPresetId(matching?.id ?? "");
    setPresetName(matching?.name ?? "");
    if (matching) setGenerationConfig(matching.config);
  }, [
    generationPresets,
    selectedModel,
    selectedProvider,
    setGenerationConfig,
    setPresetName,
    setSelectedPresetId,
  ]);

  return {
    view,
    setView,
    theme,
    setTheme,
    message,
    setMessage,
    conversationSearch,
    setConversationSearch,
    ollama,
    setOllama,
    mlx,
    setMlx,
    openai,
    setOpenai,
    selectedProvider,
    setSelectedProvider,
    selectedModel,
    setSelectedModel,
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
    config,
    setConfig,
    generationConfig,
    setGenerationConfig,
    generationPresets,
    setGenerationPresets,
    selectedPresetId,
    setSelectedPresetId,
    presetName,
    setPresetName,
    searchResults,
    setSearchResults,
    chatMessages,
    setChatMessages,
    conversations,
    setConversations,
    conversationId,
    setConversationId,
    reasoning,
    setReasoning,
    metrics,
    setMetrics,
    metricHistory,
    setMetricHistory,
    dragActive,
    setDragActive,
    documents,
    setDocuments,
    selectedDocumentIds,
    setSelectedDocumentIds,
    documentError,
    setDocumentError,
    documentNotice,
    localTools,
    setLocalTools,
    selectedFiles,
    setSelectedFiles,
    toolCommand,
    setToolCommand,
    toolOutput,
    setToolOutput,
    toolError,
    setToolError,
    generationOptions,
    applyPreset,
    matchingPresets,
    applySavedPreset,
    saveAsGenerationPreset,
    removeSelectedGenerationPreset,
    generating,
    setGenerating,
    requestIdRef,
    comparisonRequestsRef,
    requestMetricsRef,
    synthesisRequestRef,
    synthesisBufferRef,
    autoScoredComparisonRef,
    messageInputRef,
    addDroppedFiles,
    handleDocumentImport,
    handleDocumentDelete,
    handleChooseLocalFile,
    handleReadLocalFile,
    handleRunLocalCommand,
    conversationsRef,
    provider,
    availableModels,
    sendMessage,
    editUserMessage,
    regenerateLastAssistant,
    synthesizeComparison,
    synthesizeComparisonRef,
    openConversation,
    removeConversation,
    renameCurrentConversation,
    togglePinned,
    editConversationTags,
    exportConversation,
    visibleConversations,
  };
}

export type AppController = ReturnType<typeof useAppController>;
