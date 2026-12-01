import { useEffect, useState, type ChangeEvent, type Dispatch, type SetStateAction } from "react";
import {
  deleteDocument,
  extractDocumentText,
  importDocument,
  listDocuments,
  type DocumentSummary,
} from "../services/documents";

export function useDocuments(setMessage: Dispatch<SetStateAction<string>>, ollamaUrl: string) {
  const [dragActive, setDragActive] = useState(false);
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<string[]>(
    () => JSON.parse(localStorage.getItem("locallm-selected-documents") ?? "[]") as string[],
  );
  const [documentError, setDocumentError] = useState("");
  // Neutral info about the last retrieval (mode, passages, fallback reason), not an error.
  const [documentNotice, setDocumentNotice] = useState("");

  useEffect(() => {
    listDocuments()
      .then(setDocuments)
      .catch(() => setDocuments([]));
  }, []);

  useEffect(() => {
    localStorage.setItem("locallm-selected-documents", JSON.stringify(selectedDocumentIds));
  }, [selectedDocumentIds]);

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

  async function handleDocumentImport(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    setDocumentError("");
    try {
      for (const file of files) {
        const content = await extractDocumentText(file);
        await importDocument(crypto.randomUUID(), file.name, content, ollamaUrl);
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

  return {
    dragActive,
    setDragActive,
    documents,
    setDocuments,
    selectedDocumentIds,
    setSelectedDocumentIds,
    documentError,
    setDocumentError,
    documentNotice,
    setDocumentNotice,
    addDroppedFiles,
    handleDocumentImport,
    handleDocumentDelete,
  };
}
