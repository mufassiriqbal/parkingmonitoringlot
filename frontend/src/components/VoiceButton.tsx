"use client";

import { useEffect, useRef, useState } from "react";
import { transcribeAudio } from "@/lib/voice";

type Props = { onTranscript: (text: string) => void };

function release(stream: MediaStream) {
  stream.getTracks().forEach((track) => track.stop());
}

export default function VoiceButton({ onTranscript }: Props) {
  const [state, setState] = useState<"idle" | "recording" | "processing">("idle");
  const [error, setError] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const mounted = useRef(false);
  const requesting = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.clearTimeout(timer.current);
      const active = recorder.current;
      if (active) {
        active.onstop = null;
        if (active.state === "recording") active.stop();
        release(active.stream);
      }
    };
  }, []);

  function stop() {
    window.clearTimeout(timer.current);
    const active = recorder.current;
    if (active?.state === "recording") active.stop();
  }

  async function start() {
    if (requesting.current) return;
    setError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Microphone needs a secure (https) connection.");
      return;
    }
    if (typeof MediaRecorder === "undefined") {
      setError("Your browser does not support recording.");
      return;
    }

    requesting.current = true;
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) return release(stream);
      const mimeType = ["audio/webm", "audio/ogg", "audio/mp4"].find((type) =>
        MediaRecorder.isTypeSupported(type),
      );
      const active = new MediaRecorder(stream, { mimeType });
      recorder.current = active;
      const chunks: Blob[] = [];
      active.ondataavailable = ({ data }) => chunks.push(data);
      active.onerror = () => {
        active.onstop = null;
        window.clearTimeout(timer.current);
        release(active.stream);
        recorder.current = null;
        setState("idle");
        setError("Recording failed. Please try again.");
      };
      active.onstop = async () => {
        window.clearTimeout(timer.current);
        release(active.stream);
        recorder.current = null;
        setState("processing");
        try {
          const blob = new Blob(chunks, { type: chunks[0]?.type || active.mimeType });
          const text = await transcribeAudio(blob);
          if (!mounted.current) return;
          if (text) onTranscript(text);
          else setError("No speech detected. Please try again.");
        } catch (cause) {
          if (mounted.current) {
            setError(cause instanceof Error ? cause.message : "Transcription failed.");
          }
        } finally {
          if (mounted.current) setState("idle");
        }
      };
      active.start();
      setState("recording");
      timer.current = window.setTimeout(stop, 30_000);
    } catch {
      if (stream) release(stream);
      recorder.current = null;
      if (mounted.current) setError("Cannot use the microphone. Check browser permissions.");
    } finally {
      requesting.current = false;
    }
  }

  const recording = state === "recording";
  const processing = state === "processing";
  return (
    <>
      <button
        type="button"
        className="chat-mic"
        aria-label={recording ? "Stop recording" : "Voice input"}
        disabled={processing}
        onClick={recording ? stop : start}
      >
        {recording ? (
          <><span className="voice-dot" />Stop</>
        ) : (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <rect x="9" y="2" width="6" height="12" rx="3" />
            <path d="M5 10a7 7 0 0 0 14 0M12 17v5M9 22h6" />
          </svg>
        )}
      </button>
      <span className="voice-status" aria-live="polite">
        {recording ? "Listening..." : processing ? "Transcribing..." : error}
      </span>
    </>
  );
}
