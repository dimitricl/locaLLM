import { invoke } from "@tauri-apps/api/core";

export type DocumentSummary = {
  id: string;
  name: string;
  extension: string;
  size_bytes: number;
  created_at: string;
  /** Passages the document is split into. */
  passages: number;
  /** Passages with an embedding; semantic search needs all of them. */
  indexed: number;
};

export type Retrieval = {
  context: string;
  mode: "embeddings" | "keywords" | "none";
  passages: number;
  warning: string | null;
};

export const listDocuments = () => invoke<DocumentSummary[]>("list_documents");
export const importDocument = (id: string, name: string, content: string, baseUrl?: string) =>
  invoke<DocumentSummary>("import_document", { id, name, content, baseUrl });
export const setEmbeddingModel = (model: string) =>
  invoke<void>("set_embedding_model", { model: model.trim() || null });
export const deleteDocument = (id: string) => invoke<void>("delete_document", { id });
export const retrieveDocumentContext = (selectedIds: string[], query: string, baseUrl?: string) =>
  invoke<Retrieval>("retrieve_document_context", { selectedIds, query, baseUrl });

/** Max size of a file sent to the backend for text extraction (mirrors MAX_FILE_BYTES in extract.rs). */
export const MAX_IMPORT_BYTES = 50 * 1024 * 1024;

/**
 * Extract plain text from any supported file (PDF, Word, PowerPoint, Excel, OpenDocument, EPUB,
 * HTML, RTF, or text-like files) locally in the Rust backend. The raw bytes are sent as the IPC body.
 */
export async function extractDocumentText(file: File): Promise<string> {
  if (file.size > MAX_IMPORT_BYTES) throw new Error(`${file.name} : fichier supérieur à 50 Mio`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  return invoke<string>("extract_document_text", bytes, {
    headers: { "x-file-name": encodeURIComponent(file.name) },
  });
}
