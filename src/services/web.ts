import { invoke } from "@tauri-apps/api/core";

export type SearchResult = {
  title: string;
  url: string;
  snippet: string;
  /** Start of the page text when the page could be read, empty otherwise. */
  content: string;
};

export function searchWeb(query: string): Promise<SearchResult[]> {
  return invoke<SearchResult[]>("web_search", { query });
}
