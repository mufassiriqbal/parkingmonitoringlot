"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchStatus, getParkingSocketUrl } from "@/lib/api";
import type { HistoryEvent, ParkingStatus } from "@/lib/types";

const MAX_TRANSITIONS = 50;
const DISCONNECTED_STATUS_POLL_MS = 10000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isParkingStatus(value: unknown): value is ParkingStatus {
  return (
    isRecord(value) &&
    isRecord(value.camera) &&
    typeof value.camera.camera_id === "string" &&
    typeof value.camera.connected === "boolean" &&
    typeof value.occupied === "number" &&
    typeof value.vacant === "number" &&
    typeof value.total === "number" &&
    typeof value.inference_ms === "number" &&
    Array.isArray(value.slots) &&
    value.slots.every(
      (slot) =>
        isRecord(slot) &&
        typeof slot.slot_id === "string" &&
        (slot.status === "occupied" || slot.status === "vacant"),
    )
  );
}

function collectEvents(value: unknown, cameraId: string): HistoryEvent[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectEvents(item, cameraId));
  }
  if (!isRecord(value)) {
    return [];
  }

  const nested = value.data ?? value.events;
  if (nested !== undefined) {
    return collectEvents(nested, cameraId);
  }

  if (
    typeof value.slot_id !== "string" ||
    typeof value.old !== "string" ||
    typeof value.new !== "string"
  ) {
    return [];
  }

  return [
    {
      camera_id: typeof value.camera_id === "string" ? value.camera_id : cameraId,
      slot_id: value.slot_id,
      old: value.old,
      new: value.new,
      at: typeof value.at === "string" ? value.at : new Date().toISOString(),
    },
  ];
}

export function useParkingSocket() {
  const [status, setStatus] = useState<ParkingStatus | null>(null);
  const [transitions, setTransitions] = useState<HistoryEvent[]>([]);
  const [connected, setConnected] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const statusRef = useRef<ParkingStatus | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const unknownLoggedRef = useRef(false);

  const refreshStatus = useCallback(async () => {
    try {
      const next = await fetchStatus();
      statusRef.current = next;
      setStatus(next);
      setApiError(null);
    } catch (reason: unknown) {
      setApiError(reason instanceof Error ? reason.message : "API offline.");
    }
  }, []);

  useEffect(() => {
    let stopped = false;
    let retryTimer: number | undefined;
    let retryDelay = 1000;

    const updateStatus = (next: ParkingStatus) => {
      if (stopped) return;
      statusRef.current = next;
      setStatus(next);
      setApiError(null);
    };

    const logUnknown = (message: unknown) => {
      if (unknownLoggedRef.current) return;
      unknownLoggedRef.current = true;
      const shape = isRecord(message) ? Object.keys(message) : typeof message;
      console.warn("Ignoring an unknown parking WebSocket message shape:", shape);
    };

    const scheduleReconnect = () => {
      if (stopped || retryTimer !== undefined || socketRef.current) return;
      const delay = retryDelay;
      retryDelay = Math.min(retryDelay * 2, 10000);
      retryTimer = window.setTimeout(() => {
        retryTimer = undefined;
        connect();
      }, delay);
    };

    const handleMessage = (raw: unknown) => {
      if (isRecord(raw) && raw.type === "transition") {
        const events = collectEvents(raw, statusRef.current?.camera.camera_id ?? "");
        if (events.length === 0) {
          logUnknown(raw);
          return;
        }
        setTransitions((current) => [...current, ...events].slice(-MAX_TRANSITIONS));
        return;
      }

      if (isParkingStatus(raw)) {
        updateStatus(raw);
        return;
      }
      logUnknown(raw);
    };

    const connect = () => {
      if (stopped || socketRef.current) return;
      let url: string;
      try {
        url = getParkingSocketUrl();
        const currentSocket = new WebSocket(url);
        socketRef.current = currentSocket;

        currentSocket.addEventListener("open", () => {
          if (stopped || socketRef.current !== currentSocket) return;
          retryDelay = 1000;
          setConnected(true);
        });
        currentSocket.addEventListener("message", (event: MessageEvent<unknown>) => {
          if (socketRef.current !== currentSocket) return;
          try {
            handleMessage(JSON.parse(String(event.data)) as unknown);
          } catch {
            logUnknown("invalid JSON");
          }
        });
        currentSocket.addEventListener("close", () => {
          if (socketRef.current === currentSocket) socketRef.current = null;
          if (stopped || socketRef.current !== null) return;
          setConnected(false);
          scheduleReconnect();
        });
        currentSocket.addEventListener("error", () => {
          currentSocket.close();
        });
      } catch {
        socketRef.current = null;
        setConnected(false);
        scheduleReconnect();
      }
    };

    void fetchStatus()
      .then((next) => {
        if (!stopped && !statusRef.current) updateStatus(next);
      })
      .catch((reason: unknown) => {
        if (!stopped) {
          setApiError(reason instanceof Error ? reason.message : "API offline.");
        }
      });
    connect();

    return () => {
      stopped = true;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      const activeSocket = socketRef.current;
      socketRef.current = null;
      activeSocket?.close();
    };
  }, []);

  useEffect(() => {
    if (connected) return;
    const timer = window.setInterval(() => {
      void refreshStatus();
    }, DISCONNECTED_STATUS_POLL_MS);
    return () => window.clearInterval(timer);
  }, [connected, refreshStatus]);

  return { status, transitions, connected, apiError, refreshStatus };
}
