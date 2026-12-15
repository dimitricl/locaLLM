import { setEmbeddingModel } from "../services/documents";
import { useEffect, useMemo, useState } from "react";
import { getOllamaStatus, type OllamaStatus } from "../services/ollama";
import { getMlxStatus, type MlxStatus } from "../services/mlx";
import { getOpenAiStatus, type OpenAiStatus } from "../services/openai";
import type { Provider, ProviderConfig } from "../types";

export function useProviders() {
  const [ollama, setOllama] = useState<OllamaStatus | null>(null);
  const [mlx, setMlx] = useState<MlxStatus | null>(null);
  const [openai, setOpenai] = useState<OpenAiStatus | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [selectedProvider, setSelectedProvider] = useState<Provider>(
    () => (localStorage.getItem("locallm-selected-provider") as Provider | null) ?? "ollama",
  );
  const [selectedModel, setSelectedModel] = useState(
    () => localStorage.getItem("locallm-selected-model") ?? "",
  );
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

  useEffect(() => {
    void setEmbeddingModel(config.embeddingModel ?? "").catch(() => undefined);
  }, [config.embeddingModel]);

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
  }, [config.ollamaUrl, selectedModel, selectedProvider, refreshTick]);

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
  }, [config.openaiKey, config.openaiUrl, refreshTick]);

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
  }, [config.mlxUrl, refreshTick]);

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
      // Intentional: fall back to the first available model when the selection disappears.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedModel(availableModels[0]);
    }
  }, [availableModels, selectedModel]);

  useEffect(() => {
    const retry = () => setRefreshTick((tick) => tick + 1);
    // A local server may start after the app: retry while the selected
    // provider is unreachable instead of showing a stale error forever.
    const unavailable =
      selectedProvider === "openai"
        ? !openai?.available
        : selectedProvider === "mlx"
          ? !mlx?.available
          : !ollama?.available;
    window.addEventListener("focus", retry);
    // Poll unconditionally: a provider may report new facts (TinyLLM exposes
    // its resident memory, which grows after the first generation).
    const timer = window.setInterval(retry, unavailable ? 5000 : 15000);
    return () => {
      window.removeEventListener("focus", retry);
      if (timer !== null) window.clearInterval(timer);
    };
  }, [selectedProvider, ollama?.available, mlx?.available, openai?.available]);

  return {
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
    refreshProviders: () => setRefreshTick((tick) => tick + 1),
  };
}
