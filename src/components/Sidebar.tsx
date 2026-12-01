import "highlight.js/styles/github-dark.css";
import {
  MessageSquare,
  Plus,
  Search,
  Settings,
  Server,
  Trash2,
  Download,
  Pencil,
  Pin,
  FileJson,
  Tags,
} from "lucide-react";
import {} from "./MarkdownMessage";
import type { AppController } from "../hooks/useAppController";

export function Sidebar({ c }: { c: AppController }) {
  const {
    view,
    setView,
    conversationSearch,
    setConversationSearch,
    ollama,
    mlx,
    openai,
    selectedProvider,
    selectedModel,
    setChatMessages,
    conversationId,
    setConversationId,
    setReasoning,
    openConversation,
    removeConversation,
    renameCurrentConversation,
    togglePinned,
    editConversationTags,
    exportConversation,
    visibleConversations,
  } = c;

  // The footer summarises the *selected* provider: Ollama can list loaded
  // models and VRAM, an OpenAI-compatible server cannot, so it advertises the
  // model and the specs it publishes on /v1/models instead.
  const openAiModel =
    openai?.models.find((model) => model.id === selectedModel) ?? openai?.models[0];

  const providerLabel =
    selectedProvider === "openai"
      ? "OpenAI-compatible"
      : selectedProvider === "mlx"
        ? "MLX-LM"
        : "Ollama · MLX-LM";

  const providerOnline =
    selectedProvider === "openai"
      ? Boolean(openai?.available)
      : selectedProvider === "mlx"
        ? Boolean(mlx?.available)
        : Boolean(ollama?.available);

  const ollamaSummary = ollama?.available
    ? `${ollama.models.length} modèle${ollama.models.length === 1 ? "" : "s"} Ollama${
        ollama.loaded_models.length ? ` · chargé : ${ollama.loaded_models.join(", ")}` : ""
      }${
        ollama.memory_bytes !== null
          ? ` · VRAM: ${(ollama.memory_bytes / 1024 ** 3).toFixed(1)} GiB`
          : ""
      }`
    : mlx?.cached_models.length
      ? `${mlx.cached_models.length} modèle${mlx.cached_models.length === 1 ? "" : "s"} MLX en cache`
      : "Non détecté";

  const openAiSummary = openai?.available
    ? [
        openAiModel?.id ?? "no model",
        openAiModel?.parameters ? `${(openAiModel.parameters / 1e6).toFixed(1)} M params` : null,
        openAiModel?.context_length ? `${openAiModel.context_length} ctx` : null,
        openAiModel?.memory_bytes
          ? `${(openAiModel.memory_bytes / 1024 ** 2).toFixed(0)} MB RAM`
          : null,
        openai.models.length > 1 ? `${openai.models.length} modèles` : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : (openai?.error ?? "Non détecté");

  const providerSummary =
    selectedProvider === "openai"
      ? openAiSummary
      : selectedProvider === "mlx"
        ? mlx?.available
          ? `${mlx.server_models.length} servi(s) · ${mlx.cached_models.length} en cache`
          : "Non détecté"
        : ollamaSummary;

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark" aria-hidden="true">
          L
        </div>
        <div>
          <h1>LocalLLM Studio</h1>
          <p>Modèles locaux, un seul espace.</p>
        </div>
      </div>

      <button
        className="new-chat-button"
        type="button"
        onClick={() => {
          setView("chat");
          setChatMessages([]);
          setReasoning("");
          setConversationId(crypto.randomUUID());
        }}
      >
        <Plus size={17} />
        Nouvelle conversation
      </button>

      <label className="search-field">
        <Search size={16} />
        <input
          placeholder="Rechercher une conversation"
          aria-label="Rechercher une conversation"
          value={conversationSearch}
          onChange={(event) => setConversationSearch(event.target.value)}
        />
      </label>

      <div className="conversation-list">
        <p className="section-label">Historique</p>
        {visibleConversations.map((conversation) => (
          <div className="conversation-item" key={conversation.id}>
            <div
              className={`conversation-row ${conversation.id === conversationId ? "active" : ""}`}
            >
              <button
                className="conversation"
                type="button"
                onClick={() => void openConversation(conversation.id)}
              >
                <MessageSquare size={16} />
                <span>
                  <strong>{conversation.title}</strong>
                  <small>
                    {conversation.provider} · {conversation.model}
                  </small>
                </span>
              </button>
              <div className="conversation-actions">
                <button
                  className="conversation-action"
                  type="button"
                  aria-label={`Renommer ${conversation.title}`}
                  onClick={() => void renameCurrentConversation(conversation)}
                >
                  <Pencil size={13} />
                </button>
                <button
                  className="conversation-action"
                  type="button"
                  aria-label={`${conversation.pinned ? "Désépingler" : "Épingler"} ${conversation.title}`}
                  onClick={() => void togglePinned(conversation)}
                >
                  <Pin size={13} fill={conversation.pinned ? "currentColor" : "none"} />
                </button>
                <button
                  className="conversation-action"
                  type="button"
                  aria-label={`Modifier les tags de ${conversation.title}`}
                  onClick={() => void editConversationTags(conversation)}
                >
                  <Tags size={13} />
                </button>
                <button
                  className="conversation-action"
                  type="button"
                  aria-label={`Exporter ${conversation.title} en Markdown`}
                  onClick={() => void exportConversation(conversation, "markdown")}
                >
                  <Download size={13} />
                </button>
                <button
                  className="conversation-action"
                  type="button"
                  aria-label={`Exporter ${conversation.title} en JSON`}
                  onClick={() => void exportConversation(conversation, "json")}
                >
                  <FileJson size={13} />
                </button>
                <button
                  className="delete-conversation"
                  type="button"
                  aria-label={`Supprimer ${conversation.title}`}
                  onClick={() => void removeConversation(conversation.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
            {conversation.tags.length > 0 && (
              <div className="conversation-tags">
                {conversation.tags.map((tag) => (
                  <span key={tag}>#{tag}</span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="sidebar-footer">
        <button
          className={`sidebar-link ${view === "settings" ? "selected" : ""}`}
          type="button"
          onClick={() => setView("settings")}
        >
          <Settings size={17} />
          Réglages
        </button>
        <div className="provider-summary">
          <span className="provider-icon">
            <Server size={15} />
          </span>
          <span>
            <strong>{providerLabel}</strong>
            <small>{providerSummary}</small>
          </span>
          <span className={`offline-dot ${providerOnline ? "online-dot" : ""}`} />
        </div>
      </div>
    </aside>
  );
}
