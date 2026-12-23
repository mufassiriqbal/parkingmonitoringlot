"use client";

import { Room, RoomEvent, Track } from "livekit-client";
import { useEffect, useRef, useState } from "react";
import VideoOverlay from "@/components/VideoOverlay";
import { getLiveKitUrl } from "@/lib/api";
import type { Detection, Layout, ParkingStatus } from "@/lib/types";

type VideoState = "disconnected" | "connecting" | "connected";

interface VideoPanelProps {
  layout: Layout | null;
  layoutError: string | null;
  status: ParkingStatus | null;
  detections: Detection[];
}

export default function VideoPanel({
  layout,
  layoutError,
  status,
  detections,
}: VideoPanelProps) {
  const [token, setToken] = useState("");
  const [state, setState] = useState<VideoState>("disconnected");
  const [error, setError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const roomRef = useRef<Room | null>(null);
  const frame =
    status?.frame.width && status.frame.height
      ? status.frame
      : layout?.frame;

  const disconnect = () => {
    const room = roomRef.current;
    roomRef.current = null;
    if (room) void room.disconnect();
    if (videoRef.current) videoRef.current.srcObject = null;
    setState("disconnected");
  };

  const connect = async () => {
    if (!token.trim()) {
      setError("Paste a LiveKit viewer token to connect.");
      return;
    }
    setError(null);
    setState("connecting");
    const room = new Room();
    roomRef.current = room;
    room.on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind === Track.Kind.Video && videoRef.current) {
        track.attach(videoRef.current);
      }
    });
    room.on(RoomEvent.TrackUnsubscribed, (track) => {
      if (track.kind === Track.Kind.Video && videoRef.current) {
        track.detach(videoRef.current);
      }
    });
    room.on(RoomEvent.Disconnected, () => {
      if (roomRef.current === room) {
        roomRef.current = null;
        if (videoRef.current) videoRef.current.srcObject = null;
        setState("disconnected");
      }
    });

    try {
      await room.connect(getLiveKitUrl(), token.trim());
      if (roomRef.current === room) setState("connected");
    } catch {
      if (roomRef.current === room) {
        roomRef.current = null;
        setState("disconnected");
      }
      await room.disconnect();
      setError("LiveKit connection failed. Check the URL and token; it may have expired.");
    }
  };

  useEffect(
    () => () => {
      const room = roomRef.current;
      roomRef.current = null;
      if (room) void room.disconnect();
    },
    [],
  );

  return (
    <section className="panel video-panel" aria-labelledby="video-heading">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Live camera</p>
          <h2 id="video-heading">Camera feed</h2>
        </div>
        <span className="subtle-text">{state}</span>
      </div>
      <div
        className="video-frame"
        style={{ aspectRatio: frame ? `${frame.width} / ${frame.height}` : "16 / 9" }}
      >
        <video ref={videoRef} autoPlay playsInline muted aria-label="Live parking camera" />
        <VideoOverlay layout={layout} status={status} detections={detections} />
        {state !== "connected" && (
          <p className="video-placeholder">
            {state === "connecting" ? "Connecting to LiveKit..." : "Connect to view the live feed"}
          </p>
        )}
      </div>
      {layoutError && <p className="error-text">{layoutError}</p>}
      <form
        className="token-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (state === "connected" || state === "connecting") disconnect();
          else void connect();
        }}
      >
        <label className="sr-only" htmlFor="livekit-token">
          LiveKit viewer token
        </label>
        <input
          id="livekit-token"
          type="password"
          autoComplete="off"
          value={token}
          onChange={(event) => setToken(event.target.value)}
          placeholder="Paste LiveKit viewer token"
          aria-describedby={error ? "video-error" : undefined}
        />
        <button type="submit" disabled={state === "connecting"}>
          {state === "connected" ? "Disconnect" : state === "connecting" ? "Connecting..." : "Connect"}
        </button>
      </form>
      {error && (
        <p id="video-error" className="error-text" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
