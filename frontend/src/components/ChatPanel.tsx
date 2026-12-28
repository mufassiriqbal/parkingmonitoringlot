"use client";

import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { askParking } from "@/lib/chat";

type ChatMessage = {
  id: number;
  role: "user" | "assistant";
  content: string;
  toolsUsed?: string[];
};

const SUGGESTED_QUESTIONS = [
  "How many spaces are free?",
  "Which slots are occupied?",
  "What were the busiest hours today?",
];
const INITIAL_MODEL = process.env.NEXT_PUBLIC_CHAT_MODEL ?? "qwen2.5:3b";

export default function ChatPanel() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [modelName, setModelName] = useState(INITIAL_MODEL);
  const nextId = useRef(0);

  const sendQuestion = async (value: string) => {
    const trimmed = value.trim();
    if (!trimmed || waiting) return;

    setMessages((current) => [
      ...current,
      { id: nextId.current++, role: "user", content: trimmed },
    ]);
    setQuestion("");
    setWaiting(true);
    try {
      const result = await askParking(trimmed);
      setModelName(result.model);
      setMessages((current) => [
        ...current,
        {
          id: nextId.current++,
          role: "assistant",
          content: result.answer,
          toolsUsed: result.tools_used,
        },
      ]);
    } catch (error) {
      setMessages((current) => [
        ...current,
        {
          id: nextId.current++,
          role: "assistant",
          content:
            error instanceof Error
              ? error.message
              : "The parking assistant could not answer right now.",
          toolsUsed: [],
        },
      ]);
    } finally {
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

  return (
    <section className="chat-assistant" aria-label="Parking assistant chat">
      <header className="chat-header">
        <div className="chat-heading">
          <p className="chat-eyebrow">Assistant</p>
          <h1>Ask about the lot</h1>
        </div>
        <div className="chat-status" aria-live="polite">
          <span className="chat-model">{modelName}</span>
          <span
            className={`chat-status-dot${waiting ? " is-thinking" : messages[messages.length - 1]?.role === "assistant" && messages[messages.length - 1]?.toolsUsed?.length === 0 ? " is-error" : ""}`}
            aria-hidden="true"
          />
          <span className="chat-status-label">
            {waiting
              ? "Thinking"
              : messages[messages.length - 1]?.role === "assistant" &&
                  messages[messages.length - 1]?.toolsUsed?.length === 0
                ? "Error"
                : "Idle"}
          </span>
        </div>
      </header>

      <section className="chat-surface panel" aria-label="Conversation">
        <div className="chat-conversation" aria-live="polite" aria-relevant="additions">
          {messages.length === 0 && (
            <div className="chat-empty-state">
              <p className="chat-empty-copy">Select a prompt or ask about current and past lot activity.</p>
              <div className="chat-suggestions" aria-label="Suggested questions">
                {SUGGESTED_QUESTIONS.map((suggestion) => (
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
              className={`chat-message ${message.role === "user" ? "is-user" : "is-assistant"}${message.role === "assistant" && message.toolsUsed?.length === 0 ? " is-error" : ""}`}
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
          <div className="chat-scroll-anchor" aria-hidden="true" />
        </div>

        <form className="chat-composer" onSubmit={submit}>
          <label className="sr-only" htmlFor="parking-question">
            Ask about the lot
          </label>
          <textarea
            id="parking-question"
            value={question}
            disabled={waiting}
            maxLength={500}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask a question about the lot..."
            rows={2}
          />
          <div className="chat-composer-actions">
            {question.length > 400 && (
              <span className="chat-character-count">{question.length}/500</span>
            )}
            <button
              className="chat-send"
              type="submit"
              disabled={waiting || question.trim().length === 0}
            >
              Send
            </button>
          </div>
        </form>
      </section>
    </section>
  );
}