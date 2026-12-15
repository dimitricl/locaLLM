import { useEffect, useState } from "react";
import { listenToOllamaPull, pullOllamaModel, type OllamaPullEvent } from "../services/ollama";

type Props = { ollamaUrl: string; onDone: () => void };

/** Download an Ollama model by name, with progress. */
export function ModelPull({ ollamaUrl, onDone }: Props) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<OllamaPullEvent | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const unlisten = listenToOllamaPull((event) => setProgress(event));
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, []);

  async function pull() {
    const model = name.trim();
    if (!model || busy) return;
    setBusy(true);
    setError("");
    setProgress(null);
    try {
      await pullOllamaModel(model, ollamaUrl);
      setName("");
      onDone();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  }

  const percent =
    progress?.total && progress.completed
      ? Math.min(100, Math.round((progress.completed / progress.total) * 100))
      : null;

  return (
    <div className="model-pull">
      <label>
        Télécharger un modèle Ollama
        <input
          value={name}
          placeholder="qwen3:4b-instruct"
          disabled={busy}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void pull();
            }
          }}
        />
      </label>
      <button
        type="button"
        className="new-chat-button"
        disabled={busy || !name.trim()}
        onClick={() => void pull()}
      >
        {busy ? "Téléchargement…" : "Télécharger"}
      </button>
      {busy && progress && (
        <small role="status">
          {progress.status}
          {percent !== null ? ` · ${percent} %` : ""}
        </small>
      )}
      {error && (
        <p className="synthesis-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
