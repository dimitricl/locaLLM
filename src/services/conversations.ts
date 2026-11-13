import { invoke } from "@tauri-apps/api/core";

export type ConversationSummary = {
  id: string;
  title: string;
  provider: string;
  model: string;
  pinned: boolean;
  tags: string[];
  created_at: string;
  updated_at: string;
};

export type StoredMessage = { role: "user" | "assistant"; content: string };

export function listConversations(search = ""): Promise<ConversationSummary[]> {
  return invoke<ConversationSummary[]>("list_conversations", { search });
}

export function getConversation(id: string): Promise<[ConversationSummary, StoredMessage[]]> {
  return invoke<[ConversationSummary, StoredMessage[]]>("get_conversation", { id });
}

export function deleteConversation(id: string): Promise<void> {
  return invoke("delete_conversation", { id });
}

export function renameConversation(id: string, title: string): Promise<void> {
  return invoke("rename_conversation", { id, title });
}

export function setConversationPinned(id: string, pinned: boolean): Promise<void> {
  return invoke("set_conversation_pinned", { id, pinned });
}

export function setConversationTags(id: string, tags: string[]): Promise<void> {
  return invoke("set_conversation_tags", { id, tags });
}

export function saveConversation(
  conversation: ConversationSummary,
  messages: StoredMessage[],
): Promise<void> {
  return invoke("save_conversation", { conversation, messages });
}
