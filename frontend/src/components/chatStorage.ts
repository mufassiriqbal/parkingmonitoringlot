export type StoredChatMessage = {
  id: number;
  role: "user" | "assistant";
  content: string;
  toolsUsed?: string[];
  isError?: boolean;
};

export type ChatThread = {
  id: number;
  title: string;
  updatedAt: number;
};

const LEGACY_STORAGE_KEY = "omnisight_chat_history_v1";
const THREADS_KEY = "omnisight_chat_threads_v1";
const THREAD_PREFIX = "omnisight_chat_thread_";
const MAX_ITEMS = 100;

function isStoredMessage(value: unknown): value is StoredChatMessage {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  if (typeof item.id !== "number" || !Number.isFinite(item.id)) return false;
  if (item.role !== "user" && item.role !== "assistant") return false;
  if (typeof item.content !== "string") return false;
  if (item.toolsUsed !== undefined) {
    if (!Array.isArray(item.toolsUsed) || !item.toolsUsed.every((name) => typeof name === "string")) {
      return false;
    }
  }
  if (item.isError !== undefined && typeof item.isError !== "boolean") return false;
  return true;
}

function isChatThread(value: unknown): value is ChatThread {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === "number" &&
    Number.isFinite(item.id) &&
    typeof item.title === "string" &&
    typeof item.updatedAt === "number" &&
    Number.isFinite(item.updatedAt)
  );
}

function threadKey(id: number): string {
  return `${THREAD_PREFIX}${id}`;
}

function sortThreads(threads: ChatThread[]): ChatThread[] {
  return [...threads].sort((a, b) => b.updatedAt - a.updatedAt);
}

function readStoredThreads(): ChatThread[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(THREADS_KEY);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return sortThreads(parsed.filter(isChatThread));
  } catch {
    return null;
  }
}

function writeThreads(threads: ChatThread[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(THREADS_KEY, JSON.stringify(sortThreads(threads)));
  } catch {
    return;
  }
}

export function chatTitleFromMessage(content: string): string {
  const clean = content.replace(/\s+/g, " ").trim();
  if (!clean) return "New chat";
  return clean.length > 40 ? `${clean.slice(0, 40).trimEnd()}…` : clean;
}

export function loadChatHistory(): StoredChatMessage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isStoredMessage).slice(-MAX_ITEMS);
  } catch {
    return [];
  }
}

export function saveChatHistory(messages: StoredChatMessage[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(messages.slice(-MAX_ITEMS)));
  } catch {
    return;
  }
}

export function loadThreadMessages(id: number): StoredChatMessage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(threadKey(id));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isStoredMessage).slice(-MAX_ITEMS);
  } catch {
    return [];
  }
}

export function saveThreadMessages(id: number, messages: StoredChatMessage[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      threadKey(id),
      JSON.stringify(messages.slice(-MAX_ITEMS)),
    );
  } catch {
    return;
  }
}

function migrateLegacyOnce(): ChatThread[] {
  if (typeof window === "undefined") return [];
  try {
    const legacyRaw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw === null) return [];
    const parsed: unknown = JSON.parse(legacyRaw);
    const messages = Array.isArray(parsed)
      ? parsed.filter(isStoredMessage).slice(-MAX_ITEMS)
      : [];
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    if (messages.length === 0) return [];
    const firstUser = messages.find((item) => item.role === "user");
    const thread: ChatThread = {
      id: 1,
      title: firstUser ? chatTitleFromMessage(firstUser.content) : "Previous chat",
      updatedAt: Date.now(),
    };
    saveThreadMessages(thread.id, messages);
    writeThreads([thread]);
    return [thread];
  } catch {
    return [];
  }
}

export function loadChatThreads(): ChatThread[] {
  const stored = readStoredThreads();
  if (stored !== null) return stored;
  return migrateLegacyOnce();
}

export function createChatThread(): ChatThread {
  const threads = loadChatThreads();
  const id = threads.reduce((max, thread) => Math.max(max, thread.id), 0) + 1;
  const thread: ChatThread = { id, title: "New chat", updatedAt: Date.now() };
  writeThreads([thread, ...threads]);
  saveThreadMessages(id, []);
  return thread;
}

export function touchChatThread(id: number, title?: string): ChatThread[] {
  const threads = loadChatThreads();
  const next = threads.map((thread) =>
    thread.id === id
      ? {
          ...thread,
          title: title === undefined ? thread.title : title,
          updatedAt: Date.now(),
        }
      : thread,
  );
  writeThreads(next);
  return sortThreads(next);
}

export function deleteChatThread(id: number): ChatThread[] {
  const next = loadChatThreads().filter((thread) => thread.id !== id);
  writeThreads(next);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(threadKey(id));
    } catch {
      return next;
    }
  }
  return next;
}
