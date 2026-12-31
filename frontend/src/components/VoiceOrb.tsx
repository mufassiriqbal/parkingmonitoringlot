"use client";

import { useEffect, useRef, useState } from "react";
import { transcribeAudio } from "@/lib/voice";

type VoiceState = "idle" | "listening" | "thinking" | "speaking";

type Props = {
  enabled: boolean;
  onQuestion: (text: string) => Promise<void>;
  question?: string;
  answer?: string;
  speaking: boolean;
  waiting: boolean;
  stopSpeech?: () => void;
};

export default function VoiceOrb({ enabled, onQuestion, question, answer, speaking, waiting, stopSpeech }: Props) {
  const [phase, setPhase] = useState<VoiceState>("idle");
  const [level, setLevel] = useState(0);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");
  const onQuestionRef = useRef(onQuestion);
  const generation = useRef(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const context = useRef<AudioContext | null>(null);
  const frame = useRef<number | null>(null);
  const timer = useRef<number | null>(null);
  const active = useRef(false);

  useEffect(() => { onQuestionRef.current = onQuestion; }, [onQuestion]);

  function release() {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    if (timer.current !== null) window.clearTimeout(timer.current);
    frame.current = timer.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (context.current) void context.current.close().catch(() => undefined);
    context.current = null;
    setLevel(0);
  }

  function cancelRecording() {
    active.current = false;
    generation.current++;
    const current = recorder.current;
    recorder.current = null;
    if (current) {
      current.onstop = null;
      if (current.state !== "inactive") current.stop();
    }
    release();
  }

  async function startListening() {
    const turn = ++generation.current;
    active.current = true;
    setError("");
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      active.current = false;
      setError("Use https to talk.");
      return;
    }
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!active.current || generation.current !== turn) {
        mic.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = mic;
      const mimeType = ["audio/webm", "audio/ogg", "audio/mp4"].find((type) =>
        MediaRecorder.isTypeSupported(type),
      );
      const current = new MediaRecorder(mic, { mimeType });
      recorder.current = current;
      const chunks: Blob[] = [];
      current.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      current.onstop = () => {
        release();
        recorder.current = null;
        if (generation.current !== turn || !active.current) return;
        active.current = false;
        if (!chunks.length) { setProcessing(false); return; }
        void (async () => {
          try {
            const text = await transcribeAudio(new Blob(chunks, { type: current.mimeType }));
            if (generation.current !== turn) return;
            if (text) await onQuestionRef.current(text);
          } catch (cause) {
            if (generation.current === turn) {
              setError(cause instanceof Error ? cause.message : "Voice request failed.");
            }
          } finally {
            if (generation.current === turn) setProcessing(false);
          }
        })();
      };
      current.onerror = () => {
        cancelRecording();
        setProcessing(false);
        setError("Microphone recording failed.");
      };
      current.start();
      const audio = new AudioContext();
      context.current = audio;
      void audio.resume().catch(() => undefined);
      setPhase("listening");
      const analyser = audio.createAnalyser();
      analyser.fftSize = 256;
      audio.createMediaStreamSource(mic).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      let heardSpeech = false;
      let lastSpeech = 0;
      const finishTurn = () => {
        if (!active.current || generation.current !== turn) return;
        if (!heardSpeech) { cancelRecording(); setPhase("idle"); return; }
        setProcessing(true);
        setPhase("thinking");
        current.stop();
      };
      const measure = () => {
        if (!active.current || generation.current !== turn) return;
        analyser.getByteTimeDomainData(samples);
        let power = 0;
        for (const value of samples) power += (value - 128) ** 2;
        const rms = Math.sqrt(power / samples.length) / 128;
        setLevel(Math.min(1, rms * 8));
        if (rms > 0.025) { heardSpeech = true; lastSpeech = performance.now(); }
        if (heardSpeech && performance.now() - lastSpeech >= 1200) finishTurn();
        else frame.current = requestAnimationFrame(measure);
      };
      frame.current = requestAnimationFrame(measure);
      timer.current = window.setTimeout(finishTurn, 30_000);
    } catch {
      if (generation.current !== turn) return;
      cancelRecording();
      setError("Use https to talk.");
    }
  }

  useEffect(() => {
    if (enabled && !waiting && !speaking && !processing && !active.current && !error) {
      void startListening();
    }
    if (!enabled || ((waiting || speaking) && active.current)) {
      cancelRecording();
      setProcessing(false);
    }
    if (!enabled) { setPhase("idle"); setError(""); }
    return () => { if (!enabled) cancelRecording(); };
  }, [enabled, waiting, speaking, processing, error, phase]);

  useEffect(() => () => cancelRecording(), []);

  const state: VoiceState = speaking ? "speaking" : processing || waiting ? "thinking" : enabled ? phase : "idle";
  const status = error || (!enabled ? "Voice mode off" : state === "listening" ? "Listening..." : state === "thinking" ? "Thinking..." : state === "speaking" ? "Speaking..." : "Listening...");
  return (
    <section className="voice-orb-wrap" aria-label="Voice assistant" style={{ "--voice-level": level } as React.CSSProperties}>
      <button type="button" className={`voice-orb is-${state}`} aria-label="Stop speaking" disabled={!speaking} onClick={() => stopSpeech?.()}>
        <span className="voice-orb-ring" />
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <rect x="9" y="2" width="6" height="12" rx="3" />
          <path d="M5 10a7 7 0 0 0 14 0M12 17v5M9 22h6" />
        </svg>
      </button>
      {(state === "listening" || state === "speaking") && <div className="voice-wave" aria-hidden="true"><i /><i /><i /><i /><i /></div>}
      <p className="voice-status" aria-live="polite">{status}</p>
      <div className="voice-text">{question && <p className="voice-question">{question}</p>}{answer && <p className="voice-answer">{answer}</p>}</div>
    </section>
  );
}
