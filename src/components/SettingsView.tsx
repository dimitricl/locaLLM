import "highlight.js/styles/github-dark.css";
import { FileText } from "lucide-react";
import {
  revokeLocalFile,
  setLocalToolsConfig,
  type LocalToolsConfig,
} from "../services/secureTools";
import {} from "./MarkdownMessage";
import { ThemeSettings } from "./ThemeSettings";
import { ModelPull } from "./ModelPull";
import type { AppController } from "../hooks/useAppController";

export function SettingsView({ c }: { c: AppController }) {
  const {
    selectedProvider,
    selectedModel,
    config,
    setConfig,
    generationConfig,
    setGenerationConfig,
    selectedPresetId,
    presetName,
    setPresetName,
    documents,
    selectedDocumentIds,
    setSelectedDocumentIds,
    documentError,
    localTools,
    setLocalTools,
    selectedFiles,
    setSelectedFiles,
    toolCommand,
    setToolCommand,
    toolOutput,
    toolError,
    setToolError,
    applyPreset,
    matchingPresets,
    applySavedPreset,
    saveAsGenerationPreset,
    removeSelectedGenerationPreset,
    handleDocumentImport,
    handleDocumentDelete,
    handleChooseLocalFile,
    handleReadLocalFile,
    handleRunLocalCommand,
    refreshProviders,
  } = c;
  return (
    <section className="settings-view">
      <p className="eyebrow">Workspace</p>
      <h2>Settings</h2>
      <p className="welcome-copy">Configure local endpoints and test their availability.</p>
      <div className="settings-form">
        <p className="eyebrow settings-heading">Local documents</p>
        <p className="welcome-copy">
          Importez PDF, Word, Excel, Markdown, texte… Les fichiers restent en local (2 Mio de texte
          maximum). Chaque document est découpé en passages, et seuls les passages les plus
          pertinents sont envoyés au modèle.
        </p>
        <label className="document-import">
          <FileText size={16} /> Importer des documents
          <input type="file" multiple onChange={(event) => void handleDocumentImport(event)} />
        </label>
        {documentError && <p className="synthesis-error">{documentError}</p>}
        <div className="document-list">
          {documents.length === 0 && <small>Aucun document importé.</small>}
          {documents.map((document) => (
            <label className="checkbox-label" key={document.id}>
              <input
                type="checkbox"
                checked={selectedDocumentIds.includes(document.id)}
                onChange={(event) =>
                  setSelectedDocumentIds((current) =>
                    event.target.checked
                      ? [...current, document.id]
                      : current.filter((id) => id !== document.id),
                  )
                }
              />
              <span>
                {document.name}{" "}
                <small>
                  {Math.ceil(document.size_bytes / 1024)} Kio · {document.passages} passage(s) ·{" "}
                  {document.indexed === document.passages
                    ? "indexé"
                    : `${document.indexed}/${document.passages} indexés (mots-clés en attendant)`}
                </small>
              </span>
              <button
                type="button"
                className="document-delete"
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  void handleDocumentDelete(document.id);
                }}
              >
                Retirer
              </button>
            </label>
          ))}
        </div>
        <p className="eyebrow settings-heading">Bounded local tools</p>
        <p className="welcome-copy">
          Les fichiers doivent être sélectionnés explicitement. Les commandes sont désactivées par
          défaut, sans shell, avec allowlist, confirmation et limites strictes.
        </p>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={localTools.file_access_enabled}
            onChange={(event) =>
              setLocalTools({ ...localTools, file_access_enabled: event.target.checked })
            }
          />{" "}
          Enable selected-file reading
        </label>
        <button
          type="button"
          className="new-chat-button"
          onClick={() => void handleChooseLocalFile()}
          disabled={!localTools.file_access_enabled}
        >
          Select a file
        </button>
        {selectedFiles.map((path) => (
          <div className="selected-tool-file" key={path}>
            <code>{path}</code>
            <button type="button" onClick={() => void handleReadLocalFile(path)}>
              Read
            </button>
            <button
              type="button"
              className="document-delete"
              onClick={() => {
                void revokeLocalFile(path);
                setSelectedFiles((current) => current.filter((item) => item !== path));
              }}
            >
              Revoke
            </button>
          </div>
        ))}
        <label>
          Command execution
          <select
            value={localTools.command_mode}
            onChange={(event) =>
              setLocalTools({
                ...localTools,
                command_mode: event.target.value as LocalToolsConfig["command_mode"],
              })
            }
          >
            <option value="disabled">Disabled (recommended)</option>
            <option value="allowlist">Allowlist + confirmation</option>
          </select>
        </label>
        <label>
          Allowed executable names <small>(comma separated, e.g. printf)</small>
          <input
            value={localTools.allowed_commands.join(", ")}
            onChange={(event) =>
              setLocalTools({
                ...localTools,
                allowed_commands: event.target.value
                  .split(",")
                  .map((item) => item.trim())
                  .filter(Boolean),
              })
            }
            disabled={localTools.command_mode === "disabled"}
          />
        </label>
        <button
          className="new-chat-button"
          type="button"
          onClick={() =>
            void setLocalToolsConfig(localTools).catch((error) => setToolError(String(error)))
          }
        >
          Save local tools permissions
        </button>
        <label>
          Run a permitted command{" "}
          <small>Arguments are separated by spaces; never paste model output here.</small>
          <input
            value={toolCommand}
            onChange={(event) => setToolCommand(event.target.value)}
            placeholder="printf hello"
            disabled={localTools.command_mode === "disabled"}
          />
        </label>
        <button
          type="button"
          className="new-chat-button"
          onClick={() => void handleRunLocalCommand()}
          disabled={localTools.command_mode === "disabled" || !toolCommand.trim()}
        >
          Confirm and run
        </button>
        {toolOutput && <pre className="tool-output">{toolOutput}</pre>}
        {toolError && <p className="synthesis-error">{toolError}</p>}
        <ModelPull ollamaUrl={config.ollamaUrl} onDone={refreshProviders} />
        <label>
          Ollama URL
          <input
            value={config.ollamaUrl}
            onChange={(event) => setConfig({ ...config, ollamaUrl: event.target.value })}
          />
        </label>
        <label>
          Modèle d'embedding Ollama (recherche dans les documents)
          <input
            value={config.embeddingModel ?? ""}
            placeholder="embeddinggemma-2:740m-mxfp8"
            onChange={(event) => setConfig({ ...config, embeddingModel: event.target.value })}
          />
        </label>
        <label>
          MLX-LM URL
          <input
            value={config.mlxUrl}
            onChange={(event) => setConfig({ ...config, mlxUrl: event.target.value })}
          />
        </label>
        <label>
          OpenAI-compatible URL
          <input
            value={config.openaiUrl}
            onChange={(event) => setConfig({ ...config, openaiUrl: event.target.value })}
          />
        </label>
        <label>
          OpenAI-compatible API key <small>(optional)</small>
          <input
            type="password"
            value={config.openaiKey}
            onChange={(event) => setConfig({ ...config, openaiKey: event.target.value })}
            placeholder="Not required for local servers"
          />
        </label>
        <button
          className="new-chat-button"
          type="button"
          onClick={() => localStorage.setItem("locallm-provider-config", JSON.stringify(config))}
        >
          Save provider settings
        </button>
        <p className="eyebrow settings-heading">Generation</p>
        <label>
          System prompt
          <textarea
            value={generationConfig.systemPrompt}
            onChange={(event) =>
              setGenerationConfig({ ...generationConfig, systemPrompt: event.target.value })
            }
            rows={3}
          />
        </label>
        <label>
          Temperature
          <input
            type="number"
            min="0"
            max="2"
            step="0.1"
            value={generationConfig.temperature}
            onChange={(event) =>
              setGenerationConfig({
                ...generationConfig,
                temperature: Number(event.target.value),
              })
            }
          />
        </label>
        <label>
          Maximum tokens
          <input
            type="number"
            min="1"
            max="32768"
            value={generationConfig.maxTokens}
            onChange={(event) =>
              setGenerationConfig({
                ...generationConfig,
                maxTokens: Number(event.target.value),
              })
            }
          />
        </label>
        <label>
          Top P
          <input
            type="number"
            min="0"
            max="1"
            step="0.05"
            value={generationConfig.topP}
            onChange={(event) =>
              setGenerationConfig({ ...generationConfig, topP: Number(event.target.value) })
            }
          />
        </label>
        <label>
          Presence penalty
          <input
            type="number"
            min="-2"
            max="2"
            step="0.1"
            value={generationConfig.presencePenalty}
            onChange={(event) =>
              setGenerationConfig({
                ...generationConfig,
                presencePenalty: Number(event.target.value),
              })
            }
          />
        </label>
        <label>
          Frequency penalty
          <input
            type="number"
            min="-2"
            max="2"
            step="0.1"
            value={generationConfig.frequencyPenalty}
            onChange={(event) =>
              setGenerationConfig({
                ...generationConfig,
                frequencyPenalty: Number(event.target.value),
              })
            }
          />
        </label>
        <label>
          Seed <small>(empty = random)</small>
          <input
            type="number"
            min="0"
            value={generationConfig.seed ?? ""}
            onChange={(event) =>
              setGenerationConfig({
                ...generationConfig,
                seed: event.target.value === "" ? null : Number(event.target.value),
              })
            }
          />
        </label>
        <label>
          Context length
          <input
            type="number"
            min="256"
            max="131072"
            value={generationConfig.contextLength}
            onChange={(event) =>
              setGenerationConfig({
                ...generationConfig,
                contextLength: Number(event.target.value),
              })
            }
          />
        </label>
        <div className="saved-preset-controls">
          <span>
            Saved presets{" "}
            <small>
              {selectedModel
                ? `for ${selectedProvider} · ${selectedModel}`
                : "(select a model first)"}
            </small>
          </span>
          <select
            value={selectedPresetId}
            onChange={(event) => applySavedPreset(event.target.value)}
            disabled={!selectedModel}
          >
            <option value="">Select a saved preset</option>
            {matchingPresets.map((preset) => (
              <option value={preset.id} key={preset.id}>
                {preset.name}
              </option>
            ))}
          </select>
          <div className="preset-save-row">
            <input
              aria-label="Saved preset name"
              value={presetName}
              onChange={(event) => setPresetName(event.target.value)}
              placeholder="Preset name"
              maxLength={60}
              disabled={!selectedModel}
            />
            <button
              type="button"
              onClick={saveAsGenerationPreset}
              disabled={!selectedModel || !presetName.trim()}
            >
              Save preset
            </button>
            <button
              type="button"
              onClick={removeSelectedGenerationPreset}
              disabled={!selectedPresetId}
            >
              Delete
            </button>
          </div>
        </div>
        <div className="preset-actions">
          <span>Presets</span>
          <button type="button" onClick={() => applyPreset("precise")}>
            Precise
          </button>
          <button type="button" onClick={() => applyPreset("creative")}>
            Creative
          </button>
          <button type="button" onClick={() => applyPreset("code")}>
            Code
          </button>
        </div>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={generationConfig.enableThinking}
            onChange={(event) =>
              setGenerationConfig({
                ...generationConfig,
                enableThinking: event.target.checked,
              })
            }
          />{" "}
          Enable Qwen reasoning
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={generationConfig.webSearch}
            onChange={(event) =>
              setGenerationConfig({ ...generationConfig, webSearch: event.target.checked })
            }
          />{" "}
          Search DuckDuckGo automatically before sending
        </label>
        <button
          className="new-chat-button"
          type="button"
          onClick={() =>
            localStorage.setItem("locallm-generation-config", JSON.stringify(generationConfig))
          }
        >
          Save generation settings
        </button>
        <p className="eyebrow settings-heading">Apparence</p>
        <ThemeSettings c={c} />
      </div>
    </section>
  );
}
