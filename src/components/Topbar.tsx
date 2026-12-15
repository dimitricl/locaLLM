import "highlight.js/styles/github-dark.css";
import { Bot } from "lucide-react";
import {} from "./MarkdownMessage";
import type { Provider } from "../types";
import type { AppController } from "../hooks/useAppController";

export function Topbar({ c }: { c: AppController }) {
  const {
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
          <strong>{selectedModel || "Aucun modèle sélectionné"}</strong>
          <small>{provider ? `Via ${provider}` : "Aucun fournisseur connecté"}</small>
        </span>
        <select
          className="model-picker"
          value={selectedModel}
          onChange={(event) => setSelectedModel(event.target.value)}
          aria-label="Model"
        >
          <option value="">Choisir un modèle</option>
          {availableModels.map((model) => (
            <option value={model} key={model}>
              {model}
            </option>
          ))}
        </select>
      </div>
      <div className="topbar-actions">
        <label className="provider-select">
          <span>Fournisseur</span>
          <select
            value={selectedProvider}
            onChange={(event) => {
              setSelectedProvider(event.target.value as Provider);
              setSelectedModel("");
            }}
          >
            <option value="ollama">Ollama{ollama?.available ? " · connecté" : ""}</option>
            <option value="mlx">MLX-LM{mlx?.available ? " · connecté" : ""}</option>
            <option value="openai">
              OpenAI-compatible{openai?.available ? " · connecté" : ""}
            </option>
          </select>
        </label>
        <span className="connection-status" role="status">
          <span className={`offline-dot ${provider ? "online-dot" : ""}`} />{" "}
          {provider
            ? `${provider} connecté`
            : `${selectedProvider === "openai" ? "OpenAI-compatible" : selectedProvider === "mlx" ? "MLX-LM" : "Ollama"} injoignable`}
        </span>
      </div>
    </header>
  );
}
