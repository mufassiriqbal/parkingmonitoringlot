"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type UIEvent } from "react";
import { apiBase } from "@/lib/api";
import { askParking } from "@/lib/chat";
import {
  chatTitleFromMessage,
  createChatThread,
  deleteChatThread,
  loadChatThreads,
  loadThreadMessages,
  saveThreadMessages,
  touchChatThread,
  type ChatThread,
  type StoredChatMessage,
} from "./chatStorage";

import "./chat-layout.css";

type ChatMessage = StoredChatMessage;
type ChatMode = "lot+general" | "general";

const SUGGESTED_QUESTIONS = [
  "How many spaces are free?",
  "Which slots are occupied?",
  "What were the busiest hours today?",
];
const GENERAL_QUESTIONS = [
  "Explain how the occupancy detection pipeline works.",
  "What can I ask you about the parking lot?",
  "Suggest ways to reduce peak-hour congestion.",
];
const INITIAL_MODEL = process.env.NEXT_PUBLIC_CHAT_MODEL ?? "qwen2.5:3b";

function buildContextMessages(items: ChatMessage[]): Array<{ role: "user" | "assistant"; content: string }> {
  return items
    .filter((item) => item.content.trim() !== "" || item.role === "user")
    .slice(-12)
    .map((item) => ({ role: item.role, content: item.content }));
}

export default function ChatPanel() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [modelName, setModelName] = useState(INITIAL_MODEL);
  const [mode, setMode] = useState<ChatMode>("lot+general");
  const [hydrated, setHydrated] = useState(false);
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [threadFilter, setThreadFilter] = useState("");
  const [showJump, setShowJump] = useState(false);
  const nextId = useRef(0);
  const conversationRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const stickToBottomRef = useRef(true);

  useEffect(() => {
    const storedThreads = loadChatThreads();
    if (storedThreads.length === 0) {
      const created = createChatThread();
      setThreads([created]);
      setActiveThreadId(created.id);
      setMessages([]);
    } else {
      const active = storedThreads[0];
      const storedMessages = loadThreadMessages(active.id);
      setThreads(storedThreads);
      setActiveThreadId(active.id);
      setMessages(storedMessages);
      nextId.current = Math.max(0, ...storedMessages.map((item) => item.id)) + 1;
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated || activeThreadId === null) return;
    saveThreadMessages(activeThreadId, messages);
  }, [hydrated, activeThreadId, messages]);

  const jumpToBottom = () => {
    stickToBottomRef.current = true;
    setShowJump(false);
    const element = conversationRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  };

  useLayoutEffect(() => {
    jumpToBottom();
  }, [activeThreadId]);

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea || CSS.supports("field-sizing", "content")) return;
    textarea.style.height = "auto";
    textarea.style.height = textarea.scrollHeight + "px";
  }, [question]);

  useLayoutEffect(() => {
    const element = conversationRef.current;
    if (!element) return;
    const follow = () => {
      if (stickToBottomRef.current) element.scrollTop = element.scrollHeight;
    };
    follow();
    const observer = new ResizeObserver(follow);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (stickToBottomRef.current) jumpToBottom();
  }, [messages, waiting]);

  const handleConversationScroll = (event: UIEvent<HTMLDivElement>) => {
    const element = event.currentTarget;
    stickToBottomRef.current =
      element.scrollHeight - element.scrollTop - element.clientHeight < 24;
    setShowJump(!stickToBottomRef.current);
  };

  const syncNextId = (stored: ChatMessage[]) => {
    nextId.current = Math.max(0, ...stored.map((item) => item.id)) + 1;
  };

  const newChat = () => {
    if (waiting) return;
    if (activeThreadId !== null) saveThreadMessages(activeThreadId, messages);
    const created = createChatThread();
    setThreadFilter("");
    setThreads((current) => [created, ...current]);
    setActiveThreadId(created.id);
    setMessages([]);
    nextId.current = 1;
    setDrawerOpen(false);
  };

  const selectThread = (id: number) => {
    if (waiting) return;
    if (id === activeThreadId) {
      setDrawerOpen(false);
      return;
    }
    if (activeThreadId !== null) saveThreadMessages(activeThreadId, messages);
    const stored = loadThreadMessages(id);
    setActiveThreadId(id);
    setMessages(stored);
    syncNextId(stored);
    setDrawerOpen(false);
  };

  const removeThread = (id: number) => {
    if (waiting) return;
    const remaining = deleteChatThread(id);
    setThreads(remaining);
    if (id === activeThreadId) {
      if (remaining.length > 0) {
        const active = remaining[0];
        const stored = loadThreadMessages(active.id);
        setActiveThreadId(active.id);
        setMessages(stored);
        syncNextId(stored);
      } else {
        const created = createChatThread();
        setThreads([created]);
        setActiveThreadId(created.id);
        setMessages([]);
        nextId.current = 1;
      }
    }
    setDrawerOpen(false);
  };

  const streamAnswer = async (
    value: string,
    scope: ChatMode,
    assistantId: number,
    threadId: number,
    contextMessages: Array<{ role: "user" | "assistant"; content: string }>,
  ) => {
    let response: Response;
    try {
      response = await fetch(`${apiBase()}/api/chat/stream`, {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: value, mode: scope, messages: contextMessages, threadId }),
      });
    } catch {
      throw new Error("Could not reach the assistant. Check that the backend is running.");
    }

    if (response.status === 401) window.dispatchEvent(new Event("omnisight:unauthorized"));
    if (response.status === 404) {
      const result = await askParking(value);
      setModelName(result.model);
      setMessages((current) =>
        current.map((item) =>
          item.id === assistantId
            ? { ...item, content: result.answer, toolsUsed: result.tools_used }
            : item,
        ),
      );
      return;
    }

    if (!response.ok) {
      let detail = "The assistant could not answer right now.";
      try {
        const body: unknown = await response.json();
        if (body && typeof body === "object" && typeof (body as { detail?: unknown }).detail === "string") {
          detail = (body as { detail: string }).detail;
        }
      } catch {}
      throw new Error(detail);
    }

    if (!response.body) {
      throw new Error("The assistant returned an empty response.");
    }

    let answer = "";
    let toolsUsed: string[] | undefined;

    const consumeLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      const parsed: unknown = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== "object") return;
      const event = parsed as Record<string, unknown>;
      if (event.type === "delta" && typeof event.content === "string") {
        answer += event.content;
        setMessages((current) =>
          current.map((item) =>
            item.id === assistantId ? { ...item, content: answer } : item,
          ),
        );
      } else if (event.type === "done") {
        if (typeof event.answer === "string") answer = event.answer;
        if (Array.isArray(event.tools_used)) {
          toolsUsed = event.tools_used.filter(
            (name): name is string => typeof name === "string",
          );
        }
        if (typeof event.model === "string") setModelName(event.model);
      } else if (event.type === "error" && typeof event.error === "string") {
        throw new Error(event.error);
      }
    };

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      buffer += decoder.decode(chunk, { stream: true });
      let newline = buffer.indexOf("\n");
      while (newline !== -1) {
        consumeLine(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf("\n");
      }
    }
    if (buffer.trim()) consumeLine(buffer);

    setMessages((current) =>
      current.map((item) =>
        item.id === assistantId ? { ...item, content: answer, toolsUsed } : item,
      ),
    );
  };

  const sendQuestion = async (value: string) => {
    const trimmed = value.trim();
    if (!trimmed || waiting || activeThreadId === null) return;

    const threadId = activeThreadId;
    const isFirstUserMessage = !messages.some((item) => item.role === "user");
    const assistantId = nextId.current + 1;
    nextId.current += 2;
    const updatedMessages: ChatMessage[] = [
      ...messages.slice(-98),
      { id: assistantId - 1, role: "user", content: trimmed },
      { id: assistantId, role: "assistant", content: "" },
    ];
    const contextMessages = buildContextMessages(updatedMessages);
    setMessages(updatedMessages);
    if (isFirstUserMessage) {
      setThreads(touchChatThread(threadId, chatTitleFromMessage(trimmed)));
    }
    setQuestion("");
    setWaiting(true);
    stickToBottomRef.current = true;
    textareaRef.current?.focus({ preventScroll: true });
    try {
      await streamAnswer(trimmed, mode, assistantId, threadId, contextMessages);
    } catch (error) {
      const content =
        error instanceof Error
          ? error.message
          : "The assistant could not answer right now.";
      setMessages((current) =>
        current.map((item) =>
          item.id === assistantId
            ? { ...item, content, toolsUsed: [], isError: true }
            : item,
        ),
      );
    } finally {
      setThreads(touchChatThread(threadId));
      setWaiting(false);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void sendQuestion(question);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendQuestion(question);
    }
  };

  const lastMessage = messages[messages.length - 1];
  const hasError = lastMessage?.role === "assistant" && lastMessage.isError === true;
  const suggestions = mode === "general" ? GENERAL_QUESTIONS : SUGGESTED_QUESTIONS;
  const filter = threadFilter.trim().toLowerCase();
  const visibleThreads = threads.filter((thread) => thread.title.toLowerCase().includes(filter));
  const activeThread = threads.find((thread) => thread.id === activeThreadId);

  return (
    <div className="chat-layout">
      <aside className={`chat-sidebar${drawerOpen ? " is-open" : ""}`} aria-label="Chat threads">
        <div className="chat-sidebar-scroll">
          <div className="chat-sidebar-header">
            <span className="chat-sidebar-title">Chats</span>
            <button className="chat-new-button" type="button" disabled={waiting} onClick={newChat}>
              New chat
            </button>
          </div>
          <input
            className="chat-thread-search"
            type="search"
            aria-label="Search chats"
            placeholder="Search chats"
            value={threadFilter}
            onChange={(event) => setThreadFilter(event.target.value)}
          />
          {filter && visibleThreads.length === 0 && (
            <p className="chat-no-results" role="status">No matching chats</p>
          )}
          <ul className="chat-thread-list">
            {visibleThreads.map((thread) => (
              <li className="chat-thread-row" key={thread.id}>
                <div className={`chat-thread-item${thread.id === activeThreadId ? " is-active" : ""}`}>
                  <button
                    className="chat-thread-select"
                    type="button"
                    disabled={waiting}
                    aria-current={thread.id === activeThreadId ? "true" : undefined}
                    onClick={() => selectThread(thread.id)}
                  >
                    {thread.title}
                  </button>
                  <button
                    className="chat-thread-delete"
                    type="button"
                    disabled={waiting}
                    aria-label={`Delete chat: ${thread.title}`}
                    onClick={() => removeThread(thread.id)}
                  >
                    ×
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </aside>
      {drawerOpen && (
        <button
          className="chat-drawer-backdrop"
          type="button"
          aria-label="Close chat list"
          onClick={() => setDrawerOpen(false)}
        />
      )}
      <section className="chat-assistant" aria-label="Assistant chat">
        <div className="chat-thread-bar">
          <button
            className="chat-thread-toggle"
            type="button"
            aria-label="Toggle chat list"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen((open) => !open)}
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M4 7h16M4 12h16M4 17h16"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </button>
          <span className="chat-thread-current">{activeThread?.title ?? "New chat"}</span>
          <button
            className="chat-new-button chat-new-button-compact"
            type="button"
            disabled={waiting}
            onClick={newChat}
          >
            New chat
          </button>
        </div>
        <header className="chat-header">
          <div className="chat-heading">
            <p className="chat-eyebrow">Assistant</p>
            <h2 className="chat-header-title">Ask about the lot</h2>
          </div>
          <div className="chat-status" aria-live="polite">
            <span className="chat-model">{modelName}</span>
            <span
              className={`chat-status-dot${waiting ? " is-thinking" : hasError ? " is-error" : ""}`}
              aria-hidden="true"
            />
            <span className="chat-status-label">
              {waiting ? "Thinking" : hasError ? "Error" : "Idle"}
            </span>
          </div>
        </header>

        <section className="chat-surface" aria-label="Conversation">
          <div
            ref={conversationRef}
            onScroll={handleConversationScroll}
            className="chat-conversation"
            aria-live="polite"
            aria-relevant="additions"
          >
            {messages.length === 0 && (
              <div className="chat-empty-state">
                <div className="chat-welcome">
                  <span className="chat-welcome-mark" aria-hidden="true" />
                  <h1 className="chat-welcome-title">Ask about the lot</h1>
                  <span className="chat-model">{modelName}</span>
                </div>
                <p className="chat-empty-copy">
                  {mode === "general"
                    ? "Select a prompt or ask anything."
                    : "Select a prompt or ask about the lot and anything else."}
                </p>
                <div className="chat-suggestions" aria-label="Suggested questions">
                  {suggestions.map((suggestion) => (
                    <button
                      className="chat-suggestion"
                      key={suggestion}
                      type="button"
                      disabled={waiting}
                      onClick={() => void sendQuestion(suggestion)}
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((message) => (
              <article
                className={`chat-message ${message.role === "user" ? "is-user" : "is-assistant"}${message.isError ? " is-error" : ""}`}
                key={message.id}
              >
                <p className="chat-message-label">{message.role === "user" ? "You" : "Assistant"}</p>
                <p className="chat-message-body">{message.content}</p>
                {message.role === "assistant" && message.toolsUsed && message.toolsUsed.length > 0 && (
                  <p className="chat-tools">Tools: {message.toolsUsed.join(", ")}</p>
                )}
              </article>
            ))}

            {waiting && (
              <div className="chat-thinking" role="status" aria-label="Thinking">
                <span className="chat-thinking-dot" aria-hidden="true" />
                <span className="chat-thinking-dot" aria-hidden="true" />
                <span className="chat-thinking-dot" aria-hidden="true" />
              </div>
            )}
          </div>

          <form className="chat-composer" onSubmit={submit}>
            {showJump && (
              <button className="chat-jump" type="button" aria-label="Jump to bottom" onClick={jumpToBottom}>
                ↓
              </button>
            )}
            <div className="chat-mode-toggle" role="group" aria-label="Chat scope">
              <button
                className={`chat-mode-button${mode === "lot+general" ? " is-selected" : ""}`}
                type="button"
                aria-pressed={mode === "lot+general"}
                disabled={waiting}
                onClick={() => setMode("lot+general")}
              >
                Lot + General
              </button>
              <button
                className={`chat-mode-button${mode === "general" ? " is-selected" : ""}`}
                type="button"
                aria-pressed={mode === "general"}
                disabled={waiting}
                onClick={() => setMode("general")}
              >
                General
              </button>
            </div>
            <label className="sr-only" htmlFor="parking-question">
              Ask a question
            </label>
            <div className="chat-composer-pill">
              <textarea
                ref={textareaRef}
                id="parking-question"
                value={question}
                readOnly={waiting}
                maxLength={500}
                onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  mode === "general"
                    ? "Ask anything..."
                    : "Ask about the lot or anything else..."
                }
                rows={1}
              />
              {question.length > 400 && (
                <span className="chat-character-count">{question.length}/500</span>
              )}
              <button
                type="button"
                className="chat-mic"
                aria-label="Voice input (coming soon)"
                aria-disabled="true"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <rect x="9" y="2" width="6" height="12" rx="3" />
                  <path d="M5 10a7 7 0 0 0 14 0M12 17v5M9 22h6" />
                </svg>
              </button>
              <button
                className="chat-send"
                type="submit"
                disabled={waiting || question.trim().length === 0}
                aria-label="Send"
              >
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M12 19V5m0 0-6 6m6-6 6 6"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </div>
          </form>
        </section>
      </section>
    </div>
  );
}
