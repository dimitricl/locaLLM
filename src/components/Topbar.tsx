import "highlight.js/styles/github-dark.css";
import { Bot, SlidersHorizontal } from "lucide-react";
import {} from "./MarkdownMessage";
import type { Provider } from "../types";
import type { AppController } from "../hooks/useAppController";

export function Topbar({ c }: { c: AppController }) {
  const {
    setView,
    ollama,
    mlx,
    openai,
    selectedProvider,
    setSelectedProvider,
    selectedModel,
    setSelectedModel,
    provider,
    availableModels,
  } = c;
  return (
    <header className="topbar">
      <div className="model-select">
        <Bot size={17} />
        <span>
          <strong>{selectedModel || "No model selected"}</strong>
          <small>{provider ? `Using ${provider}` : "No provider connected"}</small>
        </span>
        <select
          className="model-picker"
          value={selectedModel}
          onChange={(event) => setSelectedModel(event.target.value)}
          aria-label="Model"
        >
          <option value="">Select model</option>
          {availableModels.map((model) => (
            <option value={model} key={model}>
              {model}
            </option>
          ))}
        </select>
      </div>
      <div className="topbar-actions">
        <label className="provider-select">
          <span>Provider</span>
          <select
            value={selectedProvider}
            onChange={(event) => {
              setSelectedProvider(event.target.value as Provider);
              setSelectedModel("");
            }}
          >
            <option value="ollama">Ollama{ollama?.available ? " · connected" : ""}</option>
            <option value="mlx">MLX-LM{mlx?.available ? " · connected" : ""}</option>
            <option value="openai">
              OpenAI-compatible{openai?.available ? " · connected" : ""}
            </option>
          </select>
        </label>
        <span className="connection-status">
          <span className={`offline-dot ${provider ? "online-dot" : ""}`} />{" "}
          {provider
            ? `${provider} connected`
            : `${selectedProvider === "openai" ? "OpenAI-compatible" : selectedProvider === "mlx" ? "MLX-LM" : "Ollama"} unsupported/unavailable`}
        </span>
        <button
          className="icon-button"
          type="button"
          aria-label="Model settings"
          title="Open model settings"
          onClick={() => setView("settings")}
        >
          <SlidersHorizontal size={18} />
        </button>
      </div>
    </header>
  );
}
