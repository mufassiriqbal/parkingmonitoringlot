"use client";

import { Room, RoomEvent, Track } from "livekit-client";
import { useEffect, useState, type RefObject } from "react";
import { apiBase } from "../lib/api";

type VideoState = "connecting" | "connected" | "offline";

interface ViewerTokenResponse {
  token: string;
  url: string;
  room: string;
}

function isViewerTokenResponse(value: unknown): value is ViewerTokenResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "token" in value &&
    typeof value.token === "string" &&
    "url" in value &&
    typeof value.url === "string" &&
    "room" in value &&
    typeof value.room === "string"
  );
}

export function useLiveKitVideo(videoRef: RefObject<HTMLVideoElement | null>) {
  const [state, setState] = useState<VideoState>("connecting");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let room: Room | null = null;
    let retryTimer: number | undefined;
    let requestController: AbortController | null = null;

    const scheduleReconnect = (message: string) => {
      if (cancelled || retryTimer !== undefined) return;
      setState("offline");
      setError(message);
      retryTimer = window.setTimeout(() => {
        retryTimer = undefined;
        void connect();
      }, 5000);
    };

    const connect = async () => {
      if (cancelled) return;
      setState("connecting");
      setError(null);
      let failureMessage = "Backend unavailable; retrying in 5 seconds.";

      try {
        requestController = new AbortController();
        const response = await fetch(
          `${apiBase()}/api/livekit/token?camera_id=cam01`,
          { cache: "no-store", signal: requestController.signal },
        );
        if (!response.ok) {
          failureMessage = `Viewer token request failed (${response.status}); retrying in 5 seconds.`;
          throw new Error(failureMessage);
        }

        failureMessage = "Backend returned an invalid viewer token response; retrying in 5 seconds.";
        const result: unknown = await response.json();
        if (
          typeof result !== "object" ||
          result === null ||
          !("url" in result) ||
          typeof result.url !== "string" ||
          !result.url.trim()
        ) {
          failureMessage = "Video server not configured";
          throw new Error(failureMessage);
        }
        if (!isViewerTokenResponse(result)) throw new Error(failureMessage);

        failureMessage = "LiveKit connection failed; the viewer token may have expired. Retrying in 5 seconds.";
        const nextRoom = new Room();
        room = nextRoom;
        nextRoom.on(RoomEvent.TrackSubscribed, (track) => {
          if (track.kind === Track.Kind.Video && videoRef.current) {
            track.attach(videoRef.current);
          }
        });
        nextRoom.on(RoomEvent.TrackUnsubscribed, (track) => {
          if (track.kind === Track.Kind.Video && videoRef.current) {
            track.detach(videoRef.current);
          }
        });
        nextRoom.on(RoomEvent.Disconnected, () => {
          if (room !== nextRoom) return;
          room = null;
          if (videoRef.current) videoRef.current.srcObject = null;
          scheduleReconnect("LiveKit disconnected; reconnecting in 5 seconds.");
        });

        await nextRoom.connect(result.url, result.token);
        if (!cancelled && room === nextRoom) setState("connected");
      } catch {
        const failedRoom = room;
        room = null;
        if (failedRoom) void failedRoom.disconnect();
        if (!cancelled) scheduleReconnect(failureMessage);
      }
    };

    void connect();
    return () => {
      cancelled = true;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      requestController?.abort();
      const activeRoom = room;
      room = null;
      if (activeRoom) void activeRoom.disconnect();
    };
  }, [videoRef]);

  return { state, error };
}
