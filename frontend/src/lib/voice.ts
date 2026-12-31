import { apiBase } from "./api";

const errors: Record<number, string> = {
  401: "Sign in again to use voice input.",
  413: "Recording exceeds 5 MB. Try a shorter recording.",
  415: "This recording format is unsupported.",
  422: "The recording was empty. Please try again.",
  503: "Transcription is unavailable. Please try again later.",
};

export async function transcribeAudio(blob: Blob): Promise<string> {
  const body = new FormData();
  body.append("audio", blob, "recording");
  const response = await fetch(`${apiBase()}/api/voice/transcribe`, {
    method: "POST",
    credentials: "include",
    body,
  });
  if (!response.ok) {
    throw new Error(errors[response.status] ?? "Unable to transcribe this recording.");
  }
  const result: unknown = await response.json();
  if (!result || typeof result !== "object" || !("text" in result) || typeof result.text !== "string") {
    throw new Error("Invalid transcription response.");
  }
  return result.text.trim();
}

function waitFor(target: EventTarget, name: string, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    function finish(event: Event) {
      target.removeEventListener(name, finish);
      target.removeEventListener("error", finish);
      signal.removeEventListener("abort", finish);
      if (event.type === name) resolve();
      else reject(new Error("Audio playback failed."));
    }
    target.addEventListener(name, finish);
    target.addEventListener("error", finish);
    signal.addEventListener("abort", finish);
  });
}

async function playSentence(
  text: string, audio: HTMLAudioElement, signal: AbortSignal, onAudio: () => void,
): Promise<void> {
  const response = await fetch("/api/voice/speak", {
    method: "POST", credentials: "include", signal,
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }),
  });
  if (!response.ok || !response.body) {
    throw new Error(response.status === 401 ? "Sign in again to use voice." : "Speech unavailable.");
  }
  const mime = "audio/mpeg";
  const media = typeof MediaSource !== "undefined" && MediaSource.isTypeSupported(mime)
    ? new MediaSource() : null;
  const source = media ?? await response.blob();
  signal.throwIfAborted();
  const url = URL.createObjectURL(source);
  try {
    const opened = media && waitFor(media, "sourceopen", signal);
    audio.src = url;
    audio.onplaying = onAudio;
    const feed = async () => {
      if (!media) return;
      await opened;
      const buffer = media.addSourceBuffer(mime);
      const reader = response.body!.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        signal.throwIfAborted();
        buffer.appendBuffer(value.slice().buffer);
        await waitFor(buffer, "updateend", signal);
      }
      media.endOfStream();
    };
    await Promise.all([waitFor(audio, "ended", signal), feed(), audio.play()]);
  } finally {
    audio.onplaying = null;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    URL.revokeObjectURL(url);
  }
}

export function speakQueue(sentences: string[], onAudio: () => void = () => {}) {
  const controller = new AbortController();
  const audio = new Audio();
  const { signal } = controller;
  let tail = Promise.resolve();

  function stop() {
    controller.abort();
    audio.pause();
  }

  function push(items: string[]) {
    if (signal.aborted) return;
    for (const item of items) {
      // The speech endpoint accepts at most 500 characters per request.
      for (const part of item.trim().match(/[\s\S]{1,500}/gu) ?? []) {
        tail = tail.then(() => playSentence(part, audio, signal, onAudio));
      }
    }
    void tail.catch(() => stop());
  }

  push(sentences);
  return { push, stop, finished: () => tail };
}

export function speakStreaming(text: string, onAudio: () => void): () => void {
  return speakQueue([text], onAudio).stop;
}
