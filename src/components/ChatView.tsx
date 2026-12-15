import { isImageFile } from "../hooks/useImageAttachments";
import { useEffect, useRef, type DragEvent } from "react";
import "highlight.js/styles/github-dark.css";
import { Sparkles, Square, Send, RotateCcw, Edit3 } from "lucide-react";
import { stopGeneration } from "../services/ollama";
import { judgeWarnings } from "../services/comparison";
import { MarkdownMessage } from "./MarkdownMessage";
import type { Provider } from "../types";
import type { AppController } from "../hooks/useAppController";

export function ChatView({ c }: { c: AppController }) {
  const {
    message,
    setMessage,
    ollama,
    mlx,
    openai,
    selectedModel,
    selectedProvider,
    comparisonMode,
    setComparisonMode,
    comparisonProvider,
    setComparisonProvider,
    comparisonModel,
    setComparisonModel,
    comparisonResults,
    judgeProvider,
    setJudgeProvider,
    judgeModel,
    setJudgeModel,
    synthesis,
    comparisonScores,
    synthesisError,
    searchResults,
    chatMessages,
    reasoning,
    metrics,
    metricHistory,
    dragActive,
    setDragActive,
    generating,
    setGenerating,
    messageInputRef,
    addDroppedFiles,
    attachedImages,
    addImageFiles,
    removeImage,
    documentError,
    documentNotice,
    documents,
    selectedDocumentIds,
    setSelectedDocumentIds,
    sendMessage,
    editUserMessage,
    regenerateLastAssistant,
    synthesizeComparison,
  } = c;
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const onScroll = () => {
    const el = scrollRef.current;
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
  };
  // Any upward gesture stops following the stream at once; reaching the bottom again resumes it.
  const stopFollowing = () => {
    stickToBottom.current = false;
  };
  // Follow the stream unless the user scrolled up to read.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [chatMessages, comparisonResults, synthesis, comparisonScores, reasoning]);
  return (
    <section className="chat-view">
      <div
        className="chat-scroll"
        ref={scrollRef}
        onScroll={onScroll}
        onWheel={(event) => {
          if (event.deltaY < 0) stopFollowing();
        }}
        onTouchMove={stopFollowing}
        onPointerDown={(event) => {
          // A press on the scrollbar itself (not on content) is a manual scroll.
          if (event.target === event.currentTarget) stopFollowing();
        }}
      >
        {chatMessages.length === 0 && comparisonResults.length === 0 && (
          <div className="empty-chat">
            <div className="empty-icon">
              <Sparkles size={24} />
            </div>
            <p className="eyebrow">Ready to connect</p>
            <h2>Start a local conversation</h2>
            <p className="welcome-copy">
              Choose a provider and model from the top bar to begin chatting privately on your Mac.
            </p>
          </div>
        )}
        {(chatMessages.length > 0 || reasoning) && (
          <div className="message-list">
            {reasoning && (
              <div className="message reasoning">
                <span>
                  <strong>Thinking</strong>
                  {reasoning}
                </span>
              </div>
            )}
            {chatMessages.map((chatMessage, index) => (
              <div className={`message ${chatMessage.role}`} key={`${chatMessage.role}-${index}`}>
                <div className="message-content">
                  {chatMessage.role === "assistant" ? (
                    <MarkdownMessage
                      content={chatMessage.content}
                      live={generating && index === chatMessages.length - 1}
                    />
                  ) : (
                    <>
                      {chatMessage.images?.map((image, imageIndex) => (
                        <img
                          key={imageIndex}
                          className="message-image"
                          src={`data:image/png;base64,${image}`}
                          alt={`Image jointe ${imageIndex + 1}`}
                        />
                      ))}
                      {chatMessage.content}
                    </>
                  )}
                  <small className="message-actions">
                    {chatMessage.role === "user" ? (
                      <button
                        type="button"
                        onClick={() => editUserMessage(index)}
                        title="Edit and resend"
                      >
                        <Edit3 size={12} /> Edit
                      </button>
                    ) : index === chatMessages.length - 1 ? (
                      <button type="button" onClick={regenerateLastAssistant} title="Regenerate">
                        <RotateCcw size={12} /> Regenerate
                      </button>
                    ) : null}
                  </small>
                </div>
              </div>
            ))}
            {metrics && (
              <div className="generation-metrics">
                {metrics.eval_count !== null && (
                  <span>eval count: {metrics.eval_count} tokens</span>
                )}
                {metrics.eval_duration_ns !== null && metrics.eval_count !== null && (
                  <span>
                    eval rate: {(metrics.eval_count / (metrics.eval_duration_ns / 1e9)).toFixed(2)}{" "}
                    tokens/s
                  </span>
                )}
                {metrics.eval_duration_ns !== null && (
                  <span>eval duration: {(metrics.eval_duration_ns / 1e9).toFixed(3)}s</span>
                )}
                {metrics.prompt_eval_count !== null && (
                  <span>prompt: {metrics.prompt_eval_count} tokens</span>
                )}
              </div>
            )}
            {searchResults.length > 0 && (
              <div className="search-sources">
                <strong>Sources</strong>
                {searchResults.map((result) => (
                  <a href={result.url} target="_blank" rel="noreferrer" key={result.url}>
                    {result.title}
                  </a>
                ))}
              </div>
            )}
          </div>
        )}
        {comparisonResults.length > 0 && (
          <div className="comparison-grid">
            {comparisonResults.map((result) => (
              <article className="comparison-card" key={result.label}>
                <strong>{result.label}</strong>
                <div className="comparison-content">
                  {result.content ? <MarkdownMessage content={result.content} /> : "Generating..."}
                </div>
              </article>
            ))}
          </div>
        )}
        {(synthesis || synthesisError) && (
          <article className="synthesis-card">
            <strong>Comparison synthesis</strong>
            {synthesisError && <p className="synthesis-error">{synthesisError}</p>}
            <MarkdownMessage content={synthesis} />
          </article>
        )}
        {comparisonScores && (
          <section className="comparison-score" aria-label="Judge scores">
            <strong>
              Judge scores <small>(0–10)</small>
            </strong>
            <div className="score-grid">
              {comparisonScores.map((score, index) => (
                <div className="score-column" key={comparisonResults[index]?.label ?? index}>
                  <strong>{comparisonResults[index]?.label ?? `Response ${index + 1}`}</strong>
                  <span>
                    Accuracy<b>{score.accuracy.toFixed(1)}</b>
                  </span>
                  <span>
                    Length / relevance<b>{score.lengthRelevance.toFixed(1)}</b>
                  </span>
                  <span>
                    Sources<b>{score.sources.toFixed(1)}</b>
                  </span>
                  <span>
                    Hallucination risk<b>{score.hallucinationRisk.toFixed(1)}</b>
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
        {comparisonResults.length === 2 && !generating && (
          <div className="synthesis-controls">
            <span>Modèle juge</span>
            <select
              aria-label="Fournisseur du juge"
              value={judgeProvider}
              onChange={(event) => {
                setJudgeProvider(event.target.value as Provider);
                setJudgeModel("");
              }}
            >
              <option value="ollama">Ollama</option>
              <option value="mlx">MLX-LM</option>
              <option value="openai">OpenAI-compatible</option>
            </select>
            <select
              aria-label="Modèle du juge"
              value={judgeModel}
              onChange={(event) => setJudgeModel(event.target.value)}
            >
              <option value="">Use active model when applicable</option>
              {(judgeProvider === "ollama"
                ? ollama?.models.map((model) => model.name)
                : judgeProvider === "mlx"
                  ? mlx?.server_models.map((model) => model.id)
                  : openai?.models.map((model) => model.id)
              )?.map((model) => (
                <option value={model} key={model}>
                  {model}
                </option>
              ))}
            </select>
            <button
              className="synthesis-button"
              type="button"
              onClick={() => void synthesizeComparison()}
            >
              Synthesize comparison
            </button>
            {judgeWarnings(
              `${judgeProvider} · ${judgeModel || (judgeProvider === selectedProvider ? selectedModel : "")}`,
              comparisonResults.map((result) => result.label),
            ).map((warning) => (
              <p className="synthesis-error" key={warning} style={{ flexBasis: "100%" }}>
                {warning}
              </p>
            ))}
          </div>
        )}
      </div>
      {documents.length > 0 && (
        <div className="document-chips" aria-label="Documents utilisés pour répondre">
          <small>
            {selectedDocumentIds.length
              ? "Documents utilisés (RAG) :"
              : "Aucun document sélectionné : coche-en un pour que le modèle le lise :"}
          </small>
          {documents.map((document) => {
            const active = selectedDocumentIds.includes(document.id);
            return (
              <button
                type="button"
                key={document.id}
                className={`document-chip ${active ? "active" : ""}`}
                aria-pressed={active}
                onClick={() =>
                  setSelectedDocumentIds((current) =>
                    active ? current.filter((id) => id !== document.id) : [...current, document.id],
                  )
                }
              >
                {active ? "✓ " : ""}
                {document.name}
              </button>
            );
          })}
        </div>
      )}
      {documentNotice && (
        <p className="document-notice" style={{ whiteSpace: "pre-line" }}>
          {documentNotice}
        </p>
      )}
      {documentError && (
        <p className="synthesis-error" style={{ whiteSpace: "pre-line" }}>
          {documentError}
        </p>
      )}
      <form
        className={`composer ${dragActive ? "drag-active" : ""}`}
        onSubmit={(event) => void sendMessage(event)}
        onDragOver={(event: DragEvent<HTMLFormElement>) => {
          event.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(event: DragEvent<HTMLFormElement>) => {
          event.preventDefault();
          setDragActive(false);
          const files = Array.from(event.dataTransfer.files);
          void addImageFiles(files.filter(isImageFile));
          const others = files.filter((file) => !isImageFile(file));
          if (others.length) void addDroppedFiles(others);
        }}
      >
        {attachedImages.length > 0 && (
          <div className="image-attachments">
            {attachedImages.map((image, index) => (
              <button
                type="button"
                key={`${index}-${image.length}`}
                className="image-attachment"
                aria-label={`Retirer l'image ${index + 1}`}
                title="Retirer l'image"
                onClick={() => removeImage(index)}
              >
                <img src={`data:image/png;base64,${image}`} alt={`Image jointe ${index + 1}`} />
              </button>
            ))}
          </div>
        )}
        <textarea
          ref={messageInputRef}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder={
            selectedModel
              ? "Message votre modèle local… (déposez un fichier texte/code)"
              : "Sélectionnez un modèle…"
          }
          rows={1}
          disabled={!selectedModel || generating}
        />
        <div className="composer-footer">
          <label className="compare-toggle">
            <input
              type="checkbox"
              checked={comparisonMode}
              onChange={(event) => setComparisonMode(event.target.checked)}
            />{" "}
            Compare
          </label>
          <label className="compare-toggle" title="Joindre une image (modèle vision Ollama)">
            Image
            <input
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(event) => {
                void addImageFiles(Array.from(event.target.files ?? []));
                event.target.value = "";
              }}
            />
          </label>
          <span>Entrée envoyer · Maj+Entrée nouvelle ligne · ⌘/Ctrl+K focus</span>
          <div>
            <button
              className="icon-button stop-button"
              type="button"
              aria-label="Stop generation"
              onClick={() => {
                void stopGeneration();
                setGenerating(false);
              }}
              disabled={!generating}
            >
              <Square size={15} />
            </button>
            <button
              className="send-button"
              type="submit"
              disabled={!message.trim() || !selectedModel || generating}
              aria-label="Send message"
            >
              <Send size={16} />
            </button>
          </div>
        </div>
      </form>
      {metricHistory.length > 0 && (
        <div className="metric-history">
          Historique {selectedModel} · {metricHistory.length} génération(s) · moyenne{" "}
          {(() => {
            const values = metricHistory
              .filter((item) => item.eval_count && item.eval_duration_ns)
              .map((item) => item.eval_count! / (item.eval_duration_ns! / 1e9));
            return values.length
              ? `${(values.reduce((a, b) => a + b, 0) / values.length).toFixed(1)} tok/s`
              : "indisponible";
          })()}
        </div>
      )}
      {comparisonMode && (
        <div className="comparison-controls">
          <span>Second model</span>
          <select
            aria-label="Fournisseur du second modèle"
            value={comparisonProvider}
            onChange={(event) => {
              setComparisonProvider(event.target.value as Provider);
              setComparisonModel("");
            }}
          >
            <option value="ollama">Ollama</option>
            <option value="mlx">MLX-LM</option>
            <option value="openai">OpenAI-compatible</option>
          </select>
          <select
            aria-label="Second modèle"
            value={comparisonModel}
            onChange={(event) => setComparisonModel(event.target.value)}
          >
            <option value="">Select model</option>
            {(comparisonProvider === "ollama"
              ? ollama?.models.map((model) => model.name)
              : comparisonProvider === "mlx"
                ? mlx?.server_models.map((model) => model.id)
                : openai?.models.map((model) => model.id)
            )?.map((model) => (
              <option value={model} key={model}>
                {model}
              </option>
            ))}
          </select>
        </div>
      )}
    </section>
  );
}
