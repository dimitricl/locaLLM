import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {} from "lucide-react";
import {
  recordGenerationMetric,
  getGenerationMetrics,
  type GenerationMetric,
} from "../services/metrics";
import {
  chooseAndAuthorizeFile,
  executeLocalCommand,
  getLocalToolsConfig,
  readLocalFile,
  type LocalToolsConfig,
} from "../services/secureTools";
import {
  getOllamaStatus,
  listenToOllamaChat,
  startOllamaChat,
  stopGeneration,
  type OllamaStatus,
} from "../services/ollama";
import {
  getMlxStatus,
  listenToMlxChat,
  startMlxChat,
  type MlxStatus,
  type GenerationOptions,
} from "../services/mlx";
import {
  getOpenAiStatus,
  listenToOpenAiChat,
  startOpenAiChat,
  type OpenAiStatus,
} from "../services/openai";
import {
  deleteConversation,
  getConversation,
  listConversations,
  renameConversation,
  saveConversation,
  setConversationPinned,
  setConversationTags,
  type ConversationSummary,
} from "../services/conversations";
import { searchWeb, type SearchResult } from "../services/web";
import { parseComparisonJudgeResponse, type ComparisonScore } from "../services/comparison";
import {
  deleteDocument,
  extractDocumentText,
  importDocument,
  listDocuments,
  retrieveDocumentContext,
  type DocumentSummary,
} from "../services/documents";
import {
  deleteGenerationPreset,
  loadGenerationPresets,
  saveGenerationPreset,
  type GenerationPreset,
} from "../services/generationPresets";
import type {
  View,
  Provider,
  ProviderConfig,
  GenerationConfig,
  Theme,
  ChatMessage,
  GenerationMetrics,
} from "../types";

export function useAppController() {
  const [view, setView] = useState<View>("chat");
  const [theme, setTheme] = useState<Theme>(
    () => (localStorage.getItem("locallm-theme") as Theme | null) ?? "dark",
  );
  const [message, setMessage] = useState("");
  const [conversationSearch, setConversationSearch] = useState("");
  const [ollama, setOllama] = useState<OllamaStatus | null>(null);
  const [mlx, setMlx] = useState<MlxStatus | null>(null);
  const [openai, setOpenai] = useState<OpenAiStatus | null>(null);
  const [selectedProvider, setSelectedProvider] = useState<Provider>(
    () => (localStorage.getItem("locallm-selected-provider") as Provider | null) ?? "ollama",
  );
  const [selectedModel, setSelectedModel] = useState(
    () => localStorage.getItem("locallm-selected-model") ?? "",
  );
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
  const [config, setConfig] = useState<ProviderConfig>(() => {
    const saved = localStorage.getItem("locallm-provider-config");
    return saved
      ? (JSON.parse(saved) as ProviderConfig)
      : {
          ollamaUrl: "http://127.0.0.1:11434",
          mlxUrl: "http://127.0.0.1:8080",
          openaiUrl: "http://127.0.0.1:1234",
          openaiKey: "",
        };
  });
  const [generationConfig, setGenerationConfig] = useState<GenerationConfig>(() => {
    const saved = localStorage.getItem("locallm-generation-config");
    const parsed = saved ? (JSON.parse(saved) as GenerationConfig) : null;
    return parsed
      ? {
          ...parsed,
          topP: parsed.topP ?? 1,
          presencePenalty: parsed.presencePenalty ?? 0,
          frequencyPenalty: parsed.frequencyPenalty ?? 0,
          seed: parsed.seed ?? null,
          contextLength: parsed.contextLength ?? 4096,
          maxTokens: parsed.maxTokens === 300 ? 800 : parsed.maxTokens,
        }
      : {
          systemPrompt:
            "Tu es un assistant technique spécialisé en informatique et réseaux. Réponds exclusivement en français. Sois précis et techniquement correct.",
          temperature: 0,
          maxTokens: 800,
          topP: 1,
          presencePenalty: 0,
          frequencyPenalty: 0,
          seed: null,
          contextLength: 4096,
          enableThinking: false,
          webSearch: false,
        };
  });
  const [generationPresets, setGenerationPresets] = useState<GenerationPreset[]>(() =>
    loadGenerationPresets(),
  );
  const [selectedPresetId, setSelectedPresetId] = useState("");
  const [presetName, setPresetName] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [conversationId, setConversationId] = useState<string>(() => crypto.randomUUID());
  const [reasoning, setReasoning] = useState("");
  const [metrics, setMetrics] = useState<GenerationMetrics | null>(null);
  const [metricHistory, setMetricHistory] = useState<GenerationMetric[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<string[]>(
    () => JSON.parse(localStorage.getItem("locallm-selected-documents") ?? "[]") as string[],
  );
  const [documentError, setDocumentError] = useState("");
  const [localTools, setLocalTools] = useState<LocalToolsConfig>({
    file_access_enabled: true,
    command_mode: "disabled",
    allowed_commands: [],
  });
  const [selectedFiles, setSelectedFiles] = useState<string[]>([]);
  const [toolCommand, setToolCommand] = useState("");
  const [toolOutput, setToolOutput] = useState("");
  const [toolError, setToolError] = useState("");
  const generationOptions: GenerationOptions = {
    system_prompt: generationConfig.systemPrompt,
    temperature: generationConfig.temperature,
    max_tokens: generationConfig.maxTokens,
    top_p: generationConfig.topP,
    presence_penalty: generationConfig.presencePenalty,
    frequency_penalty: generationConfig.frequencyPenalty,
    seed: generationConfig.seed ?? undefined,
    context_length: generationConfig.contextLength,
    enable_thinking: generationConfig.enableThinking,
  };
  const applyPreset = (preset: "precise" | "creative" | "code") => {
    const presets: Record<typeof preset, Partial<GenerationConfig>> = {
      precise: {
        temperature: 0.1,
        topP: 0.9,
        presencePenalty: 0,
        frequencyPenalty: 0,
        maxTokens: 800,
      },
      creative: {
        temperature: 0.8,
        topP: 0.95,
        presencePenalty: 0.2,
        frequencyPenalty: 0.1,
        maxTokens: 1000,
      },
      code: {
        temperature: 0.2,
        topP: 0.9,
        presencePenalty: 0,
        frequencyPenalty: 0,
        maxTokens: 1200,
      },
    };
    const next = { ...generationConfig, ...presets[preset] };
    setGenerationConfig(next);
    localStorage.setItem("locallm-generation-config", JSON.stringify(next));
  };
  const matchingPresets = generationPresets.filter(
    (preset) => preset.provider === selectedProvider && preset.model === selectedModel,
  );
  const applySavedPreset = (presetId: string) => {
    setSelectedPresetId(presetId);
    const preset = generationPresets.find((item) => item.id === presetId);
    if (preset) {
      setGenerationConfig(preset.config);
      setPresetName(preset.name);
    }
  };
  const saveAsGenerationPreset = () => {
    const name = presetName.trim();
    if (!name || !selectedModel) return;
    const next = saveGenerationPreset(name, selectedProvider, selectedModel, generationConfig);
    setGenerationPresets(next);
    const saved = next.find(
      (preset) =>
        preset.name === name &&
        preset.provider === selectedProvider &&
        preset.model === selectedModel,
    );
    if (saved) setSelectedPresetId(saved.id);
  };
  const removeSelectedGenerationPreset = () => {
    if (!selectedPresetId) return;
    setGenerationPresets(deleteGenerationPreset(selectedPresetId));
    setSelectedPresetId("");
    setPresetName("");
  };
  const [generating, setGenerating] = useState(false);
  const requestIdRef = useRef("");
  const comparisonRequestsRef = useRef(new Map<string, number>());
  const requestMetricsRef = useRef(new Map<string, { provider: Provider; model: string }>());
  const synthesisRequestRef = useRef("");
  const synthesisBufferRef = useRef("");
  const autoScoredComparisonRef = useRef("");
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

  async function addDroppedFiles(files: FileList | File[]) {
    const MAX_INLINE_CHARS = 60_000;
    setDocumentError("");
    const snippets: string[] = [];
    const errors: string[] = [];
    for (const file of Array.from(files).slice(0, 5)) {
      try {
        const text = await extractDocumentText(file);
        const clipped =
          text.length > MAX_INLINE_CHARS
            ? `${text.slice(0, MAX_INLINE_CHARS)}\n[… tronqué, importe le fichier dans les documents pour une recherche complète …]`
            : text;
        snippets.push(`\n\n### ${file.name}\n\`\`\`\n${clipped}\n\`\`\``);
      } catch (error) {
        errors.push(`${file.name} : ${String(error)}`);
      }
    }
    if (snippets.length) setMessage((current) => `${current}${snippets.join("")}`);
    if (errors.length) setDocumentError(errors.join("\n"));
  }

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
    localStorage.setItem("locallm-selected-provider", selectedProvider);
    localStorage.setItem("locallm-selected-model", selectedModel);
  }, [selectedProvider, selectedModel]);

  useEffect(() => {
    let active = true;
    getOllamaStatus(config.ollamaUrl)
      .then((status) => {
        if (active) {
          setOllama(status);
          if (!selectedModel && status.models[0] && selectedProvider === "ollama")
            setSelectedModel(status.models[0].name);
        }
      })
      .catch(() => {
        if (active)
          setOllama({
            available: false,
            models: [],
            loaded_models: [],
            memory_bytes: null,
            error: "Unable to check Ollama",
          });
      });
    return () => {
      active = false;
    };
  }, [config.ollamaUrl, selectedModel, selectedProvider]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      listConversations(conversationSearch)
        .then(setConversations)
        .catch(() => setConversations([]));
    }, 150);
    return () => window.clearTimeout(timer);
  }, [conversationSearch]);

  useEffect(() => {
    listDocuments()
      .then(setDocuments)
      .catch(() => setDocuments([]));
  }, []);

  useEffect(() => {
    localStorage.setItem("locallm-selected-documents", JSON.stringify(selectedDocumentIds));
  }, [selectedDocumentIds]);
  useEffect(() => {
    void getLocalToolsConfig()
      .then(setLocalTools)
      .catch((error) => setToolError(String(error)));
  }, []);

  async function handleDocumentImport(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    setDocumentError("");
    try {
      for (const file of files) {
        const content = await extractDocumentText(file);
        await importDocument(crypto.randomUUID(), file.name, content);
      }
      setDocuments(await listDocuments());
    } catch (error) {
      setDocumentError(String(error));
    } finally {
      event.target.value = "";
    }
  }

  async function handleDocumentDelete(id: string) {
    setDocumentError("");
    try {
      await deleteDocument(id);
      setDocuments((current) => current.filter((item) => item.id !== id));
      setSelectedDocumentIds((current) => current.filter((selectedId) => selectedId !== id));
    } catch (error) {
      setDocumentError(`Unable to remove local document: ${String(error)}`);
    }
  }

  async function handleChooseLocalFile() {
    setToolError("");
    try {
      const path = await chooseAndAuthorizeFile();
      if (path)
        setSelectedFiles((current) => (current.includes(path) ? current : [...current, path]));
    } catch (error) {
      setToolError(String(error));
    }
  }

  async function handleReadLocalFile(path: string) {
    setToolError("");
    try {
      setToolOutput(await readLocalFile(path));
    } catch (error) {
      setToolError(String(error));
    }
  }

  async function handleRunLocalCommand() {
    const [program, ...args] = toolCommand.trim().split(/\s+/);
    if (!program) return;
    if (
      !window.confirm(
        `Autoriser l’exécution de « ${toolCommand} » ?\nCette commande ne vient pas automatiquement du modèle.`,
      )
    )
      return;
    setToolError("");
    setToolOutput("");
    try {
      const result = await executeLocalCommand(program, args, true);
      setToolOutput(
        `${result.stdout}${result.stderr ? `\n[stderr]\n${result.stderr}` : ""}${result.truncated ? "\n[sortie tronquée]" : ""}`,
      );
    } catch (error) {
      setToolError(String(error));
    }
  }

  // Latest list, read inside the autosave effect without re-triggering it (the effect itself updates the list).
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;

  useEffect(() => {
    if (!chatMessages.length || !selectedModel) return;
    const now = new Date().toISOString();
    const firstUserMessage = chatMessages.find((item) => item.role === "user");
    const conversation: ConversationSummary = {
      id: conversationId,
      title: firstUserMessage?.content.slice(0, 60) || "New conversation",
      provider: selectedProvider,
      model: selectedModel,
      pinned: conversationsRef.current.find((item) => item.id === conversationId)?.pinned ?? false,
      tags: conversationsRef.current.find((item) => item.id === conversationId)?.tags ?? [],
      created_at: now,
      updated_at: now,
    };
    const persist = () =>
      saveConversation(conversation, chatMessages)
        .then(() => {
          setConversations((current) => [
            conversation,
            ...current.filter((item) => item.id !== conversation.id),
          ]);
        })
        .catch(() => undefined);
    // While streaming, chatMessages changes on every chunk: debounce instead of writing to SQLite
    // per token. The effect re-runs when `generating` flips to false, which saves immediately.
    if (generating) {
      const timer = setTimeout(() => void persist(), 1500);
      return () => clearTimeout(timer);
    }
    void persist();
  }, [chatMessages, conversationId, selectedModel, selectedProvider, generating]);

  useEffect(() => {
    let active = true;
    getOpenAiStatus(config.openaiUrl, config.openaiKey)
      .then((status) => {
        if (active) setOpenai(status);
      })
      .catch(() => {
        if (active) setOpenai({ available: false, models: [], error: "Unable to check provider" });
      });
    return () => {
      active = false;
    };
  }, [config.openaiKey, config.openaiUrl]);

  useEffect(() => {
    let active = true;
    getMlxStatus(config.mlxUrl)
      .then((status) => {
        if (active) setMlx(status);
      })
      .catch(() => {
        if (active)
          setMlx({
            available: false,
            server_models: [],
            cached_models: [],
            error: "Unable to check MLX-LM",
          });
      });
    return () => {
      active = false;
    };
  }, [config.mlxUrl]);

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
  }, []);

  const provider =
    selectedProvider === "ollama" && ollama?.available
      ? "Ollama"
      : selectedProvider === "mlx" && mlx?.available
        ? "MLX-LM"
        : selectedProvider === "openai" && openai?.available
          ? "OpenAI-compatible"
          : null;
  const availableModels = useMemo(
    () =>
      selectedProvider === "ollama"
        ? (ollama?.models.map((model) => model.name) ?? [])
        : selectedProvider === "mlx"
          ? (mlx?.server_models.map((model) => model.id) ?? [])
          : (openai?.models.map((model) => model.id) ?? []),
    [selectedProvider, ollama, mlx, openai],
  );

  useEffect(() => {
    if (selectedModel && availableModels.length > 0 && !availableModels.includes(selectedModel)) {
      setSelectedModel(availableModels[0]);
    }
  }, [availableModels, selectedModel]);

  useEffect(() => {
    const matching = generationPresets.find(
      (preset) => preset.provider === selectedProvider && preset.model === selectedModel,
    );
    setSelectedPresetId(matching?.id ?? "");
    setPresetName(matching?.name ?? "");
    if (matching) setGenerationConfig(matching.config);
  }, [generationPresets, selectedModel, selectedProvider]);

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

  async function synthesizeComparison() {
    const model = judgeModel || (judgeProvider === selectedProvider ? selectedModel : "");
    if (comparisonResults.length !== 2 || !model || generating) return;
    const requestId = crypto.randomUUID();
    const prompt = `Tu es un juge impartial. Compare ces deux réponses au même sujet et évalue chacune, puis donne une synthèse libre concise en français.
Réponds UNIQUEMENT avec un objet JSON valide (sans markdown) selon exactement ce schéma :
{"synthesis":"conclusion libre en français","scores":[{"accuracy":0,"length_relevance":0,"sources":0,"hallucination_risk":0},{"accuracy":0,"length_relevance":0,"sources":0,"hallucination_risk":0}]}
Le tableau scores doit contenir exactement deux objets, dans le même ordre que les réponses. Les scores sont de 0 à 10. accuracy = exactitude factuelle, length_relevance = longueur et pertinence, sources = qualité et présence des sources, hallucination_risk = risque d’affirmations inventées (10 = risque élevé).

Réponse 1 (${comparisonResults[0].label}):
${comparisonResults[0].content}

Réponse 2 (${comparisonResults[1].label}):
${comparisonResults[1].content}`;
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
          generationOptions,
        );
      else if (judgeProvider === "mlx")
        await startMlxChat(
          model,
          [{ role: "user", content: prompt }],
          requestId,
          config.mlxUrl,
          generationOptions,
        );
      else
        await startOpenAiChat(
          model,
          [{ role: "user", content: prompt }],
          requestId,
          config.openaiUrl,
          config.openaiKey,
          generationOptions,
        );
    } catch (error) {
      setSynthesis(`Error: ${String(error)}`);
      setGenerating(false);
      synthesisRequestRef.current = "";
    }
  }

  // Always points at the latest closure so the auto-scoring effect needn't depend on it.
  const synthesizeComparisonRef = useRef(synthesizeComparison);
  synthesizeComparisonRef.current = synthesizeComparison;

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

  async function openConversation(id: string) {
    try {
      const [conversation, messages] = await getConversation(id);
      setConversationId(conversation.id);
      setSelectedProvider(conversation.provider as Provider);
      setSelectedModel(conversation.model);
      setChatMessages(
        messages.filter(
          (message): message is ChatMessage =>
            message.role === "user" || message.role === "assistant",
        ),
      );
      setReasoning("");
      setComparisonResults([]);
      setSynthesis("");
      setComparisonScores(null);
      setSynthesisError("");
      setView("chat");
    } catch (error) {
      setChatMessages([
        { role: "assistant", content: `Error loading conversation: ${String(error)}` },
      ]);
    }
  }

  async function removeConversation(id: string) {
    try {
      await deleteConversation(id);
      setConversations((current) => current.filter((conversation) => conversation.id !== id));
      if (conversationId === id) {
        setChatMessages([]);
        setConversationId(crypto.randomUUID());
      }
    } catch (error) {
      setChatMessages((current) => [
        ...current,
        { role: "assistant", content: `Error deleting conversation: ${String(error)}` },
      ]);
    }
  }

  async function renameCurrentConversation(conversation: ConversationSummary) {
    const title = window.prompt("Conversation title", conversation.title);
    if (title === null || !title.trim() || title.trim() === conversation.title) return;
    try {
      await renameConversation(conversation.id, title.trim());
      setConversations((current) =>
        current.map((item) =>
          item.id === conversation.id ? { ...item, title: title.trim() } : item,
        ),
      );
    } catch (error) {
      setChatMessages((current) => [
        ...current,
        { role: "assistant", content: `Error renaming conversation: ${String(error)}` },
      ]);
    }
  }

  async function togglePinned(conversation: ConversationSummary) {
    try {
      await setConversationPinned(conversation.id, !conversation.pinned);
      setConversations((current) =>
        current.map((item) =>
          item.id === conversation.id ? { ...item, pinned: !conversation.pinned } : item,
        ),
      );
    } catch (error) {
      setChatMessages((current) => [
        ...current,
        { role: "assistant", content: `Error updating conversation: ${String(error)}` },
      ]);
    }
  }

  async function editConversationTags(conversation: ConversationSummary) {
    const input = window.prompt(
      "Tags séparés par des virgules (10 maximum)",
      conversation.tags.join(", "),
    );
    if (input === null) return;
    const tags = input
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);
    try {
      await setConversationTags(conversation.id, tags);
      setConversations((current) =>
        current.map((item) =>
          item.id === conversation.id ? { ...item, tags: [...new Set(tags)].slice(0, 10) } : item,
        ),
      );
    } catch (error) {
      setChatMessages((current) => [
        ...current,
        { role: "assistant", content: `Error updating tags: ${String(error)}` },
      ]);
    }
  }

  async function exportConversation(
    conversation: ConversationSummary,
    format: "markdown" | "json",
  ) {
    try {
      const [, messages] = await getConversation(conversation.id);
      const content =
        format === "json"
          ? JSON.stringify({ conversation, messages }, null, 2)
          : `# ${conversation.title}\n\n${messages.map((message) => `## ${message.role === "user" ? "User" : "Assistant"}\n\n${message.content}`).join("\n\n")}\n`;
      const blob = new Blob([content], {
        type: format === "json" ? "application/json" : "text/markdown",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${conversation.title.replace(/[^a-z0-9-_]+/gi, "-").slice(0, 80) || "conversation"}.${format === "json" ? "json" : "md"}`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setChatMessages((current) => [
        ...current,
        { role: "assistant", content: `Error exporting conversation: ${String(error)}` },
      ]);
    }
  }

  const visibleConversations = conversations;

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
