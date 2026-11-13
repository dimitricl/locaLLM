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
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark" aria-hidden="true">
          L
        </div>
        <div>
          <h1>LocalLLM Studio</h1>
          <p>Local models, one workspace.</p>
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
        New conversation
      </button>

      <label className="search-field">
        <Search size={16} />
        <input
          placeholder="Search conversations"
          aria-label="Search conversations"
          value={conversationSearch}
          onChange={(event) => setConversationSearch(event.target.value)}
        />
      </label>

      <div className="conversation-list">
        <p className="section-label">History</p>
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
              <button
                className="conversation-action"
                type="button"
                aria-label={`Rename ${conversation.title}`}
                onClick={() => void renameCurrentConversation(conversation)}
              >
                <Pencil size={13} />
              </button>
              <button
                className="conversation-action"
                type="button"
                aria-label={`${conversation.pinned ? "Unpin" : "Pin"} ${conversation.title}`}
                onClick={() => void togglePinned(conversation)}
              >
                <Pin size={13} fill={conversation.pinned ? "currentColor" : "none"} />
              </button>
              <button
                className="conversation-action"
                type="button"
                aria-label={`Edit tags for ${conversation.title}`}
                onClick={() => void editConversationTags(conversation)}
              >
                <Tags size={13} />
              </button>
              <button
                className="conversation-action"
                type="button"
                aria-label={`Export ${conversation.title} as Markdown`}
                onClick={() => void exportConversation(conversation, "markdown")}
              >
                <Download size={13} />
              </button>
              <button
                className="conversation-action"
                type="button"
                aria-label={`Export ${conversation.title} as JSON`}
                onClick={() => void exportConversation(conversation, "json")}
              >
                <FileJson size={13} />
              </button>
              <button
                className="delete-conversation"
                type="button"
                aria-label={`Delete ${conversation.title}`}
                onClick={() => void removeConversation(conversation.id)}
              >
                <Trash2 size={14} />
              </button>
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
          Settings
        </button>
        <div className="provider-summary">
          <span className="provider-icon">
            <Server size={15} />
          </span>
          <span>
            <strong>Ollama · MLX-LM</strong>
            <small>
              {ollama?.available
                ? `${ollama.models.length} Ollama model${ollama.models.length === 1 ? "" : "s"}${ollama.loaded_models.length ? ` · loaded: ${ollama.loaded_models.join(", ")}` : ""}${ollama.memory_bytes !== null ? ` · VRAM: ${(ollama.memory_bytes / 1024 ** 3).toFixed(1)} GiB` : ""}`
                : mlx?.cached_models.length
                  ? `${mlx.cached_models.length} cached MLX model${mlx.cached_models.length === 1 ? "" : "s"}`
                  : "Not detected"}
            </small>
          </span>
          <span className={`offline-dot ${ollama?.available ? "online-dot" : ""}`} />
        </div>
      </div>
    </aside>
  );
}
