import { apiBase } from "./api";

type ChatOptions = {
  mode?: "lot+general" | "general";
  messages?: Array<{ role: "user" | "assistant"; content: string }>;
  threadId?: number;
  signal?: AbortSignal;
};

export function splitSentences(buffer: string) {
  const sentences: string[] = [];
  let start = 0;
  for (let i = 0; i < buffer.length; i++) {
    if (!".!?\n".includes(buffer[i])) continue;
    if (buffer[i] === "." && /\d/.test(buffer[i - 1] ?? "") && /\d/.test(buffer[i + 1] ?? "")) continue;
    while (i + 1 < buffer.length && ".!?".includes(buffer[i + 1])) i++;
    const sentence = buffer.slice(start, i + 1).trim();
    if (sentence) sentences.push(sentence);
    start = i + 1;
  }
  return { sentences, remainder: buffer.slice(start) };
}

export async function streamChat(
  question: string,
  onDelta: (delta: string) => void,
  onDone: (tools: string[], model: string | null) => void,
  { signal, ...options }: ChatOptions = {},
): Promise<void> {
  const response = await fetch(`${apiBase()}/api/chat/stream`, {
    method: "POST",
    cache: "no-store",
    credentials: "include",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify({ question, ...options }),
    signal,
  });
  if (response.status === 401) window.dispatchEvent(new Event("omnisight:unauthorized"));
  if (!response.ok || !response.body) {
    const body: unknown = await response.json().catch(() => null);
    if (body && typeof body === "object" && "detail" in body && typeof body.detail === "string") {
      throw new Error(body.detail);
    }
    throw new Error("The assistant could not answer right now.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const events = pending.split(/\r?\n\r?\n/);
      pending = done ? "" : events.pop() ?? "";
      for (const event of events) {
        if (!event.startsWith("data:")) continue;
        const data: unknown = JSON.parse(event.slice(5));
        if (!data || typeof data !== "object") continue;
        if ("error" in data && typeof data.error === "string") throw new Error(data.error);
        if ("delta" in data && typeof data.delta === "string") onDelta(data.delta);
        if ("done" in data && data.done === true) {
          const tools = "tools_used" in data && Array.isArray(data.tools_used)
            ? data.tools_used.filter((item): item is string => typeof item === "string")
            : [];
          onDone(tools, response.headers.get("X-Chat-Model"));
          return;
        }
      }
      if (done) throw new Error("The assistant response ended early.");
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
