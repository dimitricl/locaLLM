import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  deleteConversation,
  getConversation,
  listConversations,
  renameConversation,
  saveConversation,
  setConversationPinned,
  setConversationTags,
  type ConversationSummary,
} from "../services/conversations";
import type { ChatMessage, Provider } from "../types";

interface UseConversationsParams {
  chatMessages: ChatMessage[];
  setChatMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  selectedProvider: Provider;
  setSelectedProvider: Dispatch<SetStateAction<Provider>>;
  selectedModel: string;
  setSelectedModel: Dispatch<SetStateAction<string>>;
  generating: boolean;
  /** Called after a stored conversation was loaded, to reset view-level state. */
  onConversationOpened: () => void;
}

export function useConversations({
  chatMessages,
  setChatMessages,
  selectedProvider,
  setSelectedProvider,
  selectedModel,
  setSelectedModel,
  generating,
  onConversationOpened,
}: UseConversationsParams) {
  const [conversationSearch, setConversationSearch] = useState("");
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [conversationId, setConversationId] = useState<string>(() => crypto.randomUUID());

  useEffect(() => {
    const timer = window.setTimeout(() => {
      listConversations(conversationSearch)
        .then(setConversations)
        .catch(() => setConversations([]));
    }, 150);
    return () => window.clearTimeout(timer);
  }, [conversationSearch]);

  // Latest list, read inside the autosave effect without re-triggering it (the effect itself updates the list).
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;

  useEffect(() => {
    if (!chatMessages.length || !selectedModel) return;
    const now = new Date().toISOString();
    const firstUserMessage = chatMessages.find((item) => item.role === "user");
    const existing = conversationsRef.current.find((item) => item.id === conversationId);
    const conversation: ConversationSummary = {
      id: conversationId,
      // Keep an existing (possibly renamed) title; only derive one for a new conversation.
      title: existing?.title || firstUserMessage?.content.slice(0, 60) || "New conversation",
      provider: selectedProvider,
      model: selectedModel,
      pinned: existing?.pinned ?? false,
      tags: existing?.tags ?? [],
      created_at: existing?.created_at ?? now,
      updated_at: now,
    };
    const persist = () =>
      saveConversation(conversation, chatMessages)
        .then(() => {
          setConversations((current) => [
            conversation,
            ...current.filter((item) => item.id !== conversation.id),
          ]);
        })
        .catch(() => undefined);
    // While streaming, chatMessages changes on every chunk: debounce instead of writing to SQLite
    // per token. The effect re-runs when `generating` flips to false, which saves immediately.
    if (generating) {
      const timer = setTimeout(() => void persist(), 1500);
      return () => clearTimeout(timer);
    }
    void persist();
  }, [chatMessages, conversationId, selectedModel, selectedProvider, generating]);

  async function openConversation(id: string) {
    try {
      const [conversation, messages] = await getConversation(id);
      setConversationId(conversation.id);
      setSelectedProvider(conversation.provider as Provider);
      setSelectedModel(conversation.model);
      setChatMessages(
        messages.filter(
          (message): message is ChatMessage =>
            message.role === "user" || message.role === "assistant",
        ),
      );
      onConversationOpened();
    } catch (error) {
      setChatMessages([
        { role: "assistant", content: `Error loading conversation: ${String(error)}` },
      ]);
    }
  }

  async function removeConversation(id: string) {
    try {
      await deleteConversation(id);
      setConversations((current) => current.filter((conversation) => conversation.id !== id));
      if (conversationId === id) {
        setChatMessages([]);
        setConversationId(crypto.randomUUID());
      }
    } catch (error) {
      setChatMessages((current) => [
        ...current,
        { role: "assistant", content: `Error deleting conversation: ${String(error)}` },
      ]);
    }
  }

  async function renameCurrentConversation(conversation: ConversationSummary) {
    const title = window.prompt("Conversation title", conversation.title);
    if (title === null || !title.trim() || title.trim() === conversation.title) return;
    try {
      await renameConversation(conversation.id, title.trim());
      setConversations((current) =>
        current.map((item) =>
          item.id === conversation.id ? { ...item, title: title.trim() } : item,
        ),
      );
    } catch (error) {
      setChatMessages((current) => [
        ...current,
        { role: "assistant", content: `Error renaming conversation: ${String(error)}` },
      ]);
    }
  }

  async function togglePinned(conversation: ConversationSummary) {
    try {
      await setConversationPinned(conversation.id, !conversation.pinned);
      setConversations((current) =>
        current.map((item) =>
          item.id === conversation.id ? { ...item, pinned: !conversation.pinned } : item,
        ),
      );
    } catch (error) {
      setChatMessages((current) => [
        ...current,
        { role: "assistant", content: `Error updating conversation: ${String(error)}` },
      ]);
    }
  }

  async function editConversationTags(conversation: ConversationSummary) {
    const input = window.prompt(
      "Tags séparés par des virgules (10 maximum)",
      conversation.tags.join(", "),
    );
    if (input === null) return;
    const tags = input
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);
    try {
      await setConversationTags(conversation.id, tags);
      setConversations((current) =>
        current.map((item) =>
          item.id === conversation.id ? { ...item, tags: [...new Set(tags)].slice(0, 10) } : item,
        ),
      );
    } catch (error) {
      setChatMessages((current) => [
        ...current,
        { role: "assistant", content: `Error updating tags: ${String(error)}` },
      ]);
    }
  }

  async function exportConversation(
    conversation: ConversationSummary,
    format: "markdown" | "json",
  ) {
    try {
      const [, messages] = await getConversation(conversation.id);
      const content =
        format === "json"
          ? JSON.stringify({ conversation, messages }, null, 2)
          : `# ${conversation.title}\n\n${messages.map((message) => `## ${message.role === "user" ? "User" : "Assistant"}\n\n${message.content}`).join("\n\n")}\n`;
      const blob = new Blob([content], {
        type: format === "json" ? "application/json" : "text/markdown",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${conversation.title.replace(/[^a-z0-9-_]+/gi, "-").slice(0, 80) || "conversation"}.${format === "json" ? "json" : "md"}`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setChatMessages((current) => [
        ...current,
        { role: "assistant", content: `Error exporting conversation: ${String(error)}` },
      ]);
    }
  }

  const visibleConversations = conversations;

  return {
    conversationSearch,
    setConversationSearch,
    conversations,
    setConversations,
    conversationId,
    setConversationId,
    conversationsRef,
    openConversation,
    removeConversation,
    renameCurrentConversation,
    togglePinned,
    editConversationTags,
    exportConversation,
    visibleConversations,
  };
}
