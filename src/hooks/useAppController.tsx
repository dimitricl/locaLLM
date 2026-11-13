import { useEffect, useRef, useState, type FormEvent } from "react";
import {} from "lucide-react";
import {
  recordGenerationMetric,
  getGenerationMetrics,
  type GenerationMetric,
} from "../services/metrics";
import { listenToOllamaChat, startOllamaChat, stopGeneration } from "../services/ollama";
import { listenToMlxChat, startMlxChat } from "../services/mlx";
import { listenToOpenAiChat, startOpenAiChat } from "../services/openai";
import { searchWeb, type SearchResult } from "../services/web";
import { parseComparisonJudgeResponse } from "../services/comparison";
import { retrieveDocumentContext } from "../services/documents";
import { useComparison } from "./useComparison";
import { useConversations } from "./useConversations";
import { useDocuments } from "./useDocuments";
import { useGenerationSettings } from "./useGenerationSettings";
import { useLocalTools } from "./useLocalTools";
import { useProviders } from "./useProviders";
import type { View, Provider, Theme, ChatMessage, GenerationMetrics } from "../types";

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
    addDroppedFiles,
    handleDocumentImport,
    handleDocumentDelete,
  } = useDocuments(setMessage);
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
  const requestMetricsRef = useRef(new Map<string, { provider: Provider; model: string }>());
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

  useEffect(() => {
    let disposed = false;
    // Coalesce streamed chunks into at most one React update per animation frame.
    let pendingAssistant = "";
    let frame = 0;
    const flushAssistant = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      if (!pendingAssistant) return;
      const text = pendingAssistant;
      pendingAssistant = "";
      setChatMessages((current) => {
        const last = current[current.length - 1];
        if (last?.role === "assistant") {
          return [...current.slice(0, -1), { ...last, content: last.content + text }];
        }
        return [...current, { role: "assistant", content: text }];
      });
    };
    const handleEvent = (event: {
      request_id: string;
      content: string;
      reasoning?: string;
      done: boolean;
      error: string | null;
      metrics?: GenerationMetrics;
    }) => {
      const comparisonSlot = comparisonRequestsRef.current.get(event.request_id);
      if (
        event.request_id !== requestIdRef.current &&
        event.request_id !== synthesisRequestRef.current &&
        comparisonSlot === undefined
      )
        return;
      if (event.request_id === synthesisRequestRef.current) {
        if (event.error) setSynthesis(`Error: ${event.error}`);
        else if (event.content) {
          synthesisBufferRef.current += event.content;
          setSynthesis((current) => current + event.content);
        }
        if (event.done || event.error) {
          if (!event.error) {
            const parsed = parseComparisonJudgeResponse(synthesisBufferRef.current);
            setSynthesis(parsed.synthesis);
            setComparisonScores(parsed.scores);
            setSynthesisError(parsed.error ?? "");
          }
          setGenerating(false);
          synthesisRequestRef.current = "";
        }
        return;
      }
      if (comparisonSlot !== undefined) {
        if (event.metrics) {
          const target = requestMetricsRef.current.get(event.request_id);
          if (target) {
            void recordGenerationMetric({
              provider: target.provider,
              model: target.model,
              ...event.metrics,
              recorded_at: new Date().toISOString(),
            }).catch(() => undefined);
          }
        }
        const streamedText = `${event.reasoning ? `[Thinking] ${event.reasoning}\n` : ""}${event.content ?? ""}`;
        if (streamedText && !event.error) {
          setComparisonResults((current) =>
            current.map((item, index) =>
              index === comparisonSlot ? { ...item, content: item.content + streamedText } : item,
            ),
          );
        }
        if (event.error) {
          setComparisonResults((current) =>
            current.map((item, index) =>
              index === comparisonSlot ? { ...item, content: `Error: ${event.error}` } : item,
            ),
          );
        }
        if (event.done || event.error) {
          comparisonRequestsRef.current.delete(event.request_id);
          requestMetricsRef.current.delete(event.request_id);
          if (comparisonRequestsRef.current.size === 0) setGenerating(false);
        }
        return;
      }
      if (event.error) {
        flushAssistant();
        setChatMessages((current) => [
          ...current,
          { role: "assistant", content: `Error: ${event.error}` },
        ]);
      } else {
        if (event.metrics) {
          setMetrics(event.metrics);
          const target = requestMetricsRef.current.get(event.request_id);
          if (target) {
            void recordGenerationMetric({
              provider: target.provider,
              model: target.model,
              ...event.metrics,
              recorded_at: new Date().toISOString(),
            }).catch(() => undefined);
          }
        }
        if (event.reasoning) setReasoning((current) => current + event.reasoning);
        if (!event.content) {
          if (event.done) {
            flushAssistant();
            setGenerating(false);
          }
          return;
        }
        pendingAssistant += event.content;
        if (!frame) frame = requestAnimationFrame(flushAssistant);
      }
      if (event.done || event.error) {
        flushAssistant();
        requestMetricsRef.current.delete(event.request_id);
        setGenerating(false);
      }
    };
    const ollamaListener = listenToOllamaChat(handleEvent);
    const mlxListener = listenToMlxChat(handleEvent);
    const openaiListener = listenToOpenAiChat(handleEvent);

    const cleanup = Promise.all([ollamaListener, mlxListener, openaiListener]);
    cleanup.then((unlisteners) => {
      if (disposed) unlisteners.forEach((unlisten) => unlisten());
    });

    return () => {
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      cleanup.then((unlisteners) => unlisteners.forEach((unlisten) => unlisten()));
    };
    // All dependencies are stable (refs and useState setters): listeners are registered once.
  }, [
    comparisonRequestsRef,
    setComparisonResults,
    setComparisonScores,
    setSynthesis,
    setSynthesisError,
    synthesisBufferRef,
    synthesisRequestRef,
  ]);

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

  async function sendMessage(event?: FormEvent, override?: string, baseMessages = chatMessages) {
    event?.preventDefault();
    const content = (override ?? message).trim();
    if (!content || !selectedModel || generating || (comparisonMode && !comparisonModel)) return;
    const nextRequestId = crypto.randomUUID();
    let prompt = content;
    let documentContext: string;
    try {
      documentContext = await retrieveDocumentContext(
        selectedDocumentIds,
        content,
        config.ollamaUrl,
      );
    } catch (error) {
      setDocumentError(`Unable to retrieve local documents: ${String(error)}`);
      return;
    }
    if (documentContext) {
      prompt += `\n\nContexte des documents locaux sélectionnés. Utilise-le comme source, et indique le nom du document lorsque pertinent :${documentContext}`;
    }
    if (generationConfig.webSearch) {
      const results = await searchWeb(content);
      setSearchResults(results);
      if (results.length) {
        prompt += `\n\nContexte web, vérifie les sources et cite les URLs :\n${results.map((result) => `- ${result.title}: ${result.snippet} (${result.url})`).join("\n")}`;
      }
    } else {
      setSearchResults([]);
    }

    const nextMessages = [...baseMessages, { role: "user" as const, content: prompt }];
    setChatMessages(nextMessages);
    setReasoning("");
    setMetrics(null);
    setMessage("");
    requestIdRef.current = nextRequestId;
    requestMetricsRef.current.set(nextRequestId, {
      provider: selectedProvider,
      model: selectedModel,
    });
    setGenerating(true);
    try {
      const startProvider = (providerToUse: Provider, modelToUse: string, requestId: string) => {
        if (providerToUse === "ollama")
          return startOllamaChat(
            modelToUse,
            nextMessages,
            requestId,
            config.ollamaUrl,
            generationOptions,
          );
        if (providerToUse === "mlx")
          return startMlxChat(
            modelToUse,
            nextMessages,
            requestId,
            config.mlxUrl,
            generationOptions,
          );
        return startOpenAiChat(
          modelToUse,
          nextMessages,
          requestId,
          config.openaiUrl,
          config.openaiKey,
          generationOptions,
        );
      };
      if (comparisonMode) {
        setComparisonResults([
          { label: `${selectedProvider} · ${selectedModel}`, content: "" },
          { label: `${comparisonProvider} · ${comparisonModel}`, content: "" },
        ]);
        setSynthesis("");
        setComparisonScores(null);
        setSynthesisError("");
        autoScoredComparisonRef.current = "";
        const secondRequestId = crypto.randomUUID();
        requestMetricsRef.current.set(secondRequestId, {
          provider: comparisonProvider,
          model: comparisonModel,
        });
        comparisonRequestsRef.current = new Map([
          [nextRequestId, 0],
          [secondRequestId, 1],
        ]);
        await Promise.all([
          startProvider(selectedProvider, selectedModel, nextRequestId).catch((error: unknown) => {
            if (!comparisonRequestsRef.current.has(nextRequestId)) return;
            comparisonRequestsRef.current.delete(nextRequestId);
            requestMetricsRef.current.delete(nextRequestId);
            setComparisonResults((current) =>
              current.map((item, index) =>
                index === 0 ? { ...item, content: `Error: ${String(error)}` } : item,
              ),
            );
          }),
          startProvider(comparisonProvider, comparisonModel, secondRequestId).catch(
            (error: unknown) => {
              if (!comparisonRequestsRef.current.has(secondRequestId)) return;
              comparisonRequestsRef.current.delete(secondRequestId);
              requestMetricsRef.current.delete(secondRequestId);
              setComparisonResults((current) =>
                current.map((item, index) =>
                  index === 1 ? { ...item, content: `Error: ${String(error)}` } : item,
                ),
              );
            },
          ),
        ]);
        comparisonRequestsRef.current.clear();
        requestMetricsRef.current.delete(nextRequestId);
        requestMetricsRef.current.delete(secondRequestId);
        setGenerating(false);
      } else {
        comparisonRequestsRef.current.clear();
        await startProvider(selectedProvider, selectedModel, nextRequestId);
      }
    } catch (error) {
      setChatMessages((current) => [
        ...current,
        { role: "assistant", content: `Error: ${String(error)}` },
      ]);
      requestMetricsRef.current.delete(nextRequestId);
      setGenerating(false);
    }
  }

  function editUserMessage(index: number) {
    const item = chatMessages[index];
    if (!item || item.role !== "user" || generating) return;
    setMessage(item.content);
    setChatMessages((current) => current.slice(0, index));
    messageInputRef.current?.focus();
  }

  function regenerateLastAssistant() {
    if (generating) return;
    const lastUser = chatMessages
      .map((item, index) => ({ item, index }))
      .reverse()
      .find(({ item }) => item.role === "user");
    if (!lastUser) return;
    const base = chatMessages.slice(0, lastUser.index);
    setChatMessages(base);
    void sendMessage(undefined, lastUser.item.content, base);
  }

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
