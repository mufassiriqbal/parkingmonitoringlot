"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type UIEvent } from "react";
import { splitSentences, streamChat } from "@/lib/chatStream";
import { speakQueue } from "@/lib/voice";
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

import VoiceButton from "./VoiceButton";
import VoiceOrb from "./VoiceOrb";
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
  const [firstName, setFirstName] = useState("");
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
    let active = true;
    void fetch("/api/me", { credentials: "include" })
      .then((response) => response.ok ? response.json() as Promise<unknown> : null)
      .then((profile) => {
        if (active && profile && typeof profile === "object" && "name" in profile && typeof profile.name === "string") {
          setFirstName(profile.name.trim().split(/\s+/)[0] ?? "");
        }
      })
      .catch(() => undefined);
    return () => { active = false; };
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

  const [speaking, setSpeaking] = useState(false);
  const [voiceMode, setVoiceMode] = useState(false);
  const [speechError, setSpeechError] = useState("");
  const playback = useRef<ReturnType<typeof speakQueue> | null>(null);
  const request = useRef<AbortController | null>(null);

  function stopSpeech() {
    playback.current?.stop();
    playback.current = null;
    setSpeaking(false);
  }

  useEffect(() => () => {
    request.current?.abort();
    stopSpeech();
  }, [activeThreadId]);

  const sendQuestion = async (value: string, voice = false): Promise<void> => {
    const trimmed = value.trim();
    if (!trimmed || waiting || activeThreadId === null) return;

    stopSpeech();
    setSpeechError("");
    const controller = new AbortController();
    request.current = controller;
    const queue = speakQueue([], () => setSpeaking(true));
    playback.current = queue;
    let answer = "";
    let pending = "";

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
    if (!voice) textareaRef.current?.focus({ preventScroll: true });
    try {
      await streamChat(trimmed, (delta) => {
        answer += delta;
        const content = answer;
        setMessages((current) => current.map((item) =>
          item.id === assistantId ? { ...item, content } : item,
        ));
        if (queue && playback.current === queue) {
          const { sentences, remainder } = splitSentences(pending + delta);
          pending = remainder;
          if (sentences.length) queue.push(sentences);
        }
      }, (toolsUsed, model) => {
        if (model) setModelName(model);
        setMessages((current) => current.map((item) =>
          item.id === assistantId ? { ...item, toolsUsed } : item,
        ));
        if (queue && playback.current === queue) {
          if (pending.trim()) queue.push([pending]);
          void queue.finished().catch(() => {
            if (playback.current === queue) setSpeechError("Speech unavailable.");
          }).finally(() => {
            if (playback.current === queue) stopSpeech();
          });
        }
      }, { mode, messages: contextMessages, threadId, signal: controller.signal });
      if (voice) await queue.finished().catch(() => undefined);
    } catch (error) {
      stopSpeech();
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
          <nav className="chat-drawer-links" aria-label="Chat menu">
            <Link href="/" onClick={() => setDrawerOpen(false)}>Overview</Link>
            <Link href="/reports" onClick={() => setDrawerOpen(false)}>Reports</Link>
          </nav>
          <div className="chat-sidebar-header">
            <span className="chat-sidebar-title">Chats</span>
            <button className="chat-new-button" type="button" disabled={waiting} onClick={newChat}>
              New chat
            </button>
          </div>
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
        <header className="chat-mobile-topbar">
          <button type="button" className="chat-icon-button" aria-label="Open menu" aria-expanded={drawerOpen} onClick={() => setDrawerOpen((open) => !open)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </button>
          <button type="button" className="chat-icon-button" aria-label="Open voice agent" onClick={() => setVoiceMode(true)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M3 12v1M7 8v9M11 5v14M15 8v9M19 12v1" /></svg>
          </button>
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
                  <h1 className="chat-welcome-title">{firstName ? `Welcome, ${firstName}` : "Welcome"}</h1>
                  <p className="chat-empty-copy">What&apos;s on your mind?</p>
                </div>
                <button type="button" className="chat-suggestion" onClick={() => {
                  setQuestion(suggestions[0]);
                  textareaRef.current?.focus();
                }}>
                  <strong>Check the parking lot</strong>
                  <span>{suggestions[0]}</span>
                </button>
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

          <VoiceOrb
            key={activeThreadId}
            enabled={voiceMode}
            onQuestion={(text) => sendQuestion(text, true)}
            question={messages.at(-2)?.role === "user" ? messages.at(-2)?.content : undefined}
            answer={lastMessage?.role === "assistant" ? lastMessage.content : undefined}
            speaking={speaking}
            waiting={waiting}
          />
          <div style={{ display: "flex", justifyContent: "center", gap: 12, fontSize: "0.875rem" }}>
            {speaking && !voiceMode && <button type="button" onClick={stopSpeech}>Stop playback</button>}
            {speechError && <span role="status">{speechError}</span>}
          </div>
          <form className="chat-composer" onSubmit={submit}>
            {showJump && (
              <button className="chat-jump" type="button" aria-label="Jump to bottom" onClick={jumpToBottom}>
                ↓
              </button>
            )}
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
                placeholder="Ask anything"
                rows={1}
              />
              {question.length > 400 && (
                <span className="chat-character-count">{question.length}/500</span>
              )}
              <button
                type="button"
                className="chat-voice-mode"
                aria-pressed={voiceMode}
                onClick={() => {
                  setVoiceMode((current) => !current);
                  if (voiceMode) stopSpeech();
                }}
              >
                {voiceMode ? "Stop" : "Voice mode"}
              </button>
              <VoiceButton
                key={activeThreadId}
                onTranscript={(text: string) =>
                  setQuestion((draft) => [draft.trimEnd(), text].filter(Boolean).join(" ").slice(0, 500))
                }
              />
              <button
                className="chat-send"
                type="submit"
                disabled={waiting || question.trim().length === 0}
                hidden={question.trim().length === 0}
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
          <nav className="chat-bottom-nav" aria-label="Bottom navigation">
            <Link href="/" aria-label="Overview"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m3 10 9-7 9 7v11h-6v-7H9v7H3z" /></svg></Link>
            <Link href="/chat" aria-label="Chat" aria-current="page"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 4h16v13H8l-4 4z" /></svg></Link>
            <Link href="/reports" aria-label="Reports"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg></Link>
          </nav>
        </section>
        {voiceMode && (
          <div className="voice-agent" role="dialog" aria-modal="true" aria-label="Voice agent">
            <button type="button" className="chat-icon-button voice-agent-close" aria-label="Close voice agent" onClick={() => { setVoiceMode(false); stopSpeech(); }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 5 19 19M19 5 5 19" /></svg>
            </button>
            <VoiceOrb
              key={activeThreadId}
              enabled
              onQuestion={(text: string) => sendQuestion(text, true)}
              question={messages.at(-2)?.role === "user" ? messages.at(-2)?.content : undefined}
              answer={lastMessage?.role === "assistant" ? lastMessage.content : undefined}
              speaking={speaking}
              waiting={waiting}
              stopSpeech={stopSpeech}
            />
          </div>
        )}
      </section>
    </div>
  );
}
