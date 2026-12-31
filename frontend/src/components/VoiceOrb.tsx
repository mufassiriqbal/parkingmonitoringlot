"use client";

import { useEffect, useRef, useState } from "react";
import { transcribeAudio } from "@/lib/voice";

type VoiceState = "idle" | "listening" | "thinking" | "speaking";

type Props = {
  onQuestion: (text: string) => Promise<void>;
  question?: string;
  answer?: string;
  speaking: boolean;
  waiting: boolean;
  stopSpeech: () => void;
};

export default function VoiceOrb({ onQuestion, question, answer, speaking, waiting, stopSpeech }: Props) {
  const [phase, setState] = useState<VoiceState>("idle");
  const currentQuestion = useRef(onQuestion);
  useEffect(() => { currentQuestion.current = onQuestion; }, [onQuestion]);
  const state = speaking ? "speaking" : phase;
  const [error, setError] = useState("");
  const [level, setLevel] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const recording = useRef(false);
  const mounted = useRef(true);
  const frame = useRef<number | null>(null);
  const timer = useRef<number | null>(null);

  function release() {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    if (timer.current !== null) window.clearTimeout(timer.current);
    frame.current = timer.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  }

  async function process(blob: Blob) {
    try {
      setState("thinking");
      const text = await transcribeAudio(blob);
      if (!mounted.current) return;
      if (!text) throw new Error("No speech detected. Tap to try again.");
      await currentQuestion.current(text);
      if (mounted.current) setState("idle");
    } catch (cause) {
      if (mounted.current) {
        setError(cause instanceof Error ? cause.message : "Voice request failed.");
        setState("idle");
      }
    }
  }

  function stop() {
    if (!recording.current) return;
    recording.current = false;
    release();
    if (recorder.current?.state === "recording") recorder.current.stop();
  }

  async function start() {
    setError("");
    stopSpeech();
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError("Use https to talk.");
      return;
    }
    if (typeof MediaRecorder === "undefined") {
      setError("Use https to talk.");
      return;
    }
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) {
        mic.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = mic;
      const mimeType = ["audio/webm", "audio/ogg", "audio/mp4"].find(MediaRecorder.isTypeSupported);
      const active = new MediaRecorder(mic, { mimeType });
      recorder.current = active;
      chunks.current = [];
      active.ondataavailable = (event) => { if (event.data.size) chunks.current.push(event.data); };
      active.onstop = () => {
        release();
        if (chunks.current.length) void process(new Blob(chunks.current, { type: active.mimeType }));
        else setState("idle");
      };
      active.start();
      recording.current = true;
      setState("listening");
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      context.createMediaStreamSource(mic).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      let lastSound = performance.now();
      const check = () => {
        if (!recording.current) { void context.close(); return; }
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const value of data) sum += (value - 128) ** 2;
        const rms = Math.sqrt(sum / data.length) / 128;
        setLevel(Math.min(1, rms * 8));
        if (rms > 0.025) lastSound = performance.now();
        if (performance.now() - lastSound >= 6000) { stop(); void context.close(); return; }
        frame.current = requestAnimationFrame(check);
      };
      frame.current = requestAnimationFrame(check);
      timer.current = window.setTimeout(() => { stop(); void context.close(); }, 30_000);
    } catch {
      release();
      setError("Microphone unavailable. Check browser permissions.");
      setState("idle");
    }
  }

  function toggle() {
    if (state === "listening") stop();
    else if (waiting) stopSpeech();
    else if (state !== "thinking") void start();
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      recording.current = false;
      const active = recorder.current;
      if (active) {
        active.onstop = null;
        if (active.state === "recording") active.stop();
      }
      release();
    };
  }, []);

  const status = error || (state === "idle" ? "Tap to talk" : state === "listening" ? "Listening..." : state === "thinking" ? "Thinking..." : "Speaking...");
  return (
    <section className="voice-orb-wrap">
      <button
        type="button"
        className={`voice-orb is-${state}`}
        style={{ "--voice-level": level } as React.CSSProperties}
        aria-label={state === "listening" ? "Stop listening" : state === "speaking" ? (waiting ? "Stop speaking" : "Stop speaking and listen") : "Tap to talk"}
        disabled={waiting && !speaking}
        onClick={toggle}
      >
        <span className="voice-orb-ring" aria-hidden="true" />
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <rect x="9" y="2" width="6" height="12" rx="3" />
          <path d="M5 10a7 7 0 0 0 14 0M12 17v5M9 22h6" />
        </svg>
      </button>
      {state === "speaking" && <div className="voice-wave" aria-hidden="true"><i /><i /><i /><i /><i /></div>}
      <p className="voice-status" aria-live="polite">{status}</p>
      <div className="voice-text">{question && <p className="voice-question">{question}</p>}{answer && <p className="voice-answer">{answer}</p>}</div>
    </section>
  );
}
