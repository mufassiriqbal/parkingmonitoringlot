"use client";

import { Room, RoomEvent, Track } from "livekit-client";
import { useEffect, useState, type RefObject } from "react";
import { apiBase } from "../lib/api";

type VideoState = "connecting" | "connected" | "offline";

interface ViewerTokenResponse {
  token: string;
  url: string;
  room: string;
  iceServers?: RTCIceServer[];
}

interface CachedViewerToken extends ViewerTokenResponse {
  expiresAt: number;
}

interface NetworkInformationLike {
  type?: string;
  saveData?: boolean;
}

const TOKEN_REFRESH_BUFFER_MS = 60_000;
const TOKEN_FALLBACK_TTL_MS = 5 * 60_000;
const BASE_RECONNECT_MS = 5_000;
const CARRIER_RECONNECT_MS = 15_000;
const MAX_RECONNECT_MS = 60_000;
const MEDIA_STALL_MS = 12_000;
let cachedViewerToken: CachedViewerToken | null = null;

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

function parseIceServers(value: unknown): RTCIceServer[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const servers: RTCIceServer[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null || !("urls" in item)) continue;
    const record = item as Record<string, unknown>;
    const urls = Array.isArray(record.urls)
      ? record.urls.filter((url): url is string => typeof url === "string")
      : typeof record.urls === "string"
        ? [record.urls]
        : [];
    if (!urls.length) continue;
    const server: RTCIceServer = { urls };
    if (typeof record.username === "string") server.username = record.username;
    if (typeof record.credential === "string") server.credential = record.credential;
    servers.push(server);
  }
  return servers.length ? servers : undefined;
}

function isCarrierConnection(): boolean {
  if (typeof navigator === "undefined") return false;
  const connection = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
  return connection?.type === "cellular" || connection?.saveData === true;
}

function reconnectDelayMs(attempt: number): number {
  const base = isCarrierConnection() ? CARRIER_RECONNECT_MS : BASE_RECONNECT_MS;
  const capped = Math.min(MAX_RECONNECT_MS, base * 2 ** Math.min(attempt - 1, 2));
  return Math.round(capped * (0.9 + Math.random() * 0.2));
}

function tokenExpiryMs(token: string): number | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const payload: unknown = JSON.parse(atob(padded));
    if (
      typeof payload === "object" &&
      payload !== null &&
      "exp" in payload &&
      typeof payload.exp === "number"
    ) {
      return payload.exp * 1000;
    }
  } catch {}
  return null;
}

function getCachedViewerToken(): ViewerTokenResponse | null {
  if (!cachedViewerToken) return null;
  if (cachedViewerToken.expiresAt - Date.now() <= TOKEN_REFRESH_BUFFER_MS) {
    cachedViewerToken = null;
    return null;
  }
  return cachedViewerToken;
}

function clearViewerTokenCache(): void {
  cachedViewerToken = null;
}

export function useLiveKitVideo(videoRef: RefObject<HTMLVideoElement | null>) {
  const [state, setState] = useState<VideoState>("connecting");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let room: Room | null = null;
    let retryTimer: number | undefined;
    let stallTimer: number | undefined;
    let requestController: AbortController | null = null;
    let detachFirstFrame: (() => void) | null = null;
    let failureCount = 0;
    let disconnectReason = "LiveKit disconnected; reconnecting with backoff.";

    const clearStallTimer = () => {
      if (stallTimer !== undefined) {
        window.clearTimeout(stallTimer);
        stallTimer = undefined;
      }
    };

    const clearFrameListener = () => {
      detachFirstFrame?.();
      detachFirstFrame = null;
    };

    const markHealthy = () => {
      failureCount = 0;
      clearStallTimer();
    };

    const armStallTimer = (nextRoom: Room) => {
      clearStallTimer();
      stallTimer = window.setTimeout(() => {
        stallTimer = undefined;
        const element = videoRef.current;
        if (cancelled || room !== nextRoom) return;
        if (element && element.videoWidth > 0) {
          markHealthy();
          return;
        }
        clearFrameListener();
        room = null;
        if (videoRef.current) videoRef.current.srcObject = null;
        void nextRoom.disconnect();
        scheduleReconnect("LiveKit media stalled; using snapshot fallback while reconnecting.");
      }, MEDIA_STALL_MS);
    };

    const scheduleReconnect = (message: string) => {
      if (cancelled || retryTimer !== undefined) return;
      failureCount += 1;
      setState("offline");
      setError(message);
      const delay = reconnectDelayMs(failureCount);
      retryTimer = window.setTimeout(() => {
        retryTimer = undefined;
        void connect();
      }, delay);
    };

    const connect = async () => {
      if (cancelled) return;
      if (failureCount === 0) setState("connecting");
      setError(null);
      let failureMessage = "Backend unavailable; retrying automatically.";
      let usedCachedToken = false;
      let result: ViewerTokenResponse | null = getCachedViewerToken();
      if (result) usedCachedToken = true;

      try {
        if (!result) {
          requestController = new AbortController();
          const response = await fetch(
            `${apiBase()}/api/livekit/token?camera_id=cam01`,
            { cache: "no-store", signal: requestController.signal },
          );
          requestController = null;
          if (!response.ok) {
            failureMessage = `Viewer token request failed (${response.status}); retrying automatically.`;
            throw new Error(failureMessage);
          }

          failureMessage = "Backend returned an invalid viewer token response; retrying automatically.";
          const payload: unknown = await response.json();
          if (
            typeof payload !== "object" ||
            payload === null ||
            !("url" in payload) ||
            typeof payload.url !== "string" ||
            !payload.url.trim()
          ) {
            failureMessage = "Video server not configured";
            throw new Error(failureMessage);
          }
          if (!isViewerTokenResponse(payload)) throw new Error(failureMessage);

          result = {
            token: payload.token,
            url: payload.url,
            room: payload.room,
            iceServers: parseIceServers(payload.iceServers),
          };
          cachedViewerToken = {
            ...result,
            expiresAt: tokenExpiryMs(payload.token) ?? Date.now() + TOKEN_FALLBACK_TTL_MS,
          };
        }

        failureMessage = "LiveKit connection failed; retrying automatically.";
        const nextRoom = new Room();
        room = nextRoom;
        nextRoom.on(RoomEvent.TrackSubscribed, (track) => {
          if (track.kind !== Track.Kind.Video || !videoRef.current) return;
          const element = videoRef.current;
          track.attach(element);
          clearFrameListener();
          const onFirstFrame = () => {
            detachFirstFrame = null;
            markHealthy();
          };
          if (element.videoWidth > 0) {
            markHealthy();
          } else {
            element.addEventListener("loadeddata", onFirstFrame, { once: true });
            detachFirstFrame = () => element.removeEventListener("loadeddata", onFirstFrame);
          }
        });
        nextRoom.on(RoomEvent.TrackUnsubscribed, (track) => {
          if (track.kind === Track.Kind.Video && videoRef.current) {
            track.detach(videoRef.current);
          }
        });
        nextRoom.on(RoomEvent.Reconnecting, () => {
          if (cancelled || room !== nextRoom) return;
          setState("offline");
          setError("LiveKit connection interrupted; using snapshot fallback.");
        });
        nextRoom.on(RoomEvent.Reconnected, () => {
          if (cancelled || room !== nextRoom) return;
          markHealthy();
          setState("connected");
          setError(null);
        });
        nextRoom.on(RoomEvent.Disconnected, () => {
          if (room !== nextRoom) return;
          room = null;
          clearFrameListener();
          clearStallTimer();
          if (videoRef.current) videoRef.current.srcObject = null;
          const message = disconnectReason;
          disconnectReason = "LiveKit disconnected; reconnecting with backoff.";
          scheduleReconnect(message);
        });

        const connectOptions = result.iceServers?.length
          ? { rtcConfig: { iceServers: result.iceServers } }
          : undefined;
        await nextRoom.connect(result.url, result.token, connectOptions);
        if (!cancelled && room === nextRoom) {
          setState("connected");
          armStallTimer(nextRoom);
        }
      } catch (caught) {
        if (usedCachedToken) {
          const detail = caught instanceof Error ? caught.message.toLowerCase() : "";
          if (
            detail.includes("unauthorized") ||
            detail.includes("token") ||
            detail.includes("401") ||
            detail.includes("403")
          ) {
            clearViewerTokenCache();
          }
        }
        clearFrameListener();
        clearStallTimer();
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
      if (stallTimer !== undefined) window.clearTimeout(stallTimer);
      clearFrameListener();
      requestController?.abort();
      const activeRoom = room;
      room = null;
      if (activeRoom) void activeRoom.disconnect();
    };
  }, [videoRef]);

  return { state, error };
}
