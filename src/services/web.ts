import { invoke } from "@tauri-apps/api/core";

export type SearchResult = { title: string; url: string; snippet: string };

export function searchWeb(query: string): Promise<SearchResult[]> {
  return invoke<SearchResult[]>("web_search", { query });
}
