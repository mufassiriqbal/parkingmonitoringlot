"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchHistory } from "@/lib/api";
import type { HistoryEvent, ParkingHistory } from "@/lib/types";

const REFRESH_INTERVAL_MS = 5000;
const WS_DEBOUNCE_MS = 2000;

function eventKey(event: HistoryEvent): string {
  return `${event.camera_id}:${event.slot_id}:${event.old}:${event.new}:${event.at}`;
}

export function useHistory(transitions: HistoryEvent[], connected = false) {
  const [history, setHistory] = useState<ParkingHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastFetchRef = useRef(0);
  const inFlightRef = useRef(false);

  const refresh = useCallback(async (force = false) => {
    if (
      inFlightRef.current ||
      (!force && Date.now() - lastFetchRef.current < REFRESH_INTERVAL_MS)
    ) {
      return;
    }
    inFlightRef.current = true;
    lastFetchRef.current = Date.now();
    try {
      setHistory(await fetchHistory(100));
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load history.");
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (connected) return;
    const timer = window.setInterval(() => {
      void refresh();
    }, REFRESH_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [connected, refresh]);

  useEffect(() => {
    if (!connected || transitions.length === 0) return;
    const timer = window.setTimeout(() => {
      void refresh(true);
    }, WS_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [connected, transitions, refresh]);

  const events = useMemo(() => {
    const merged = new Map<string, HistoryEvent>();
    for (const event of history?.events ?? []) merged.set(eventKey(event), event);
    for (const event of transitions) merged.set(eventKey(event), event);
    return Array.from(merged.values())
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
      .slice(0, 100);
  }, [history, transitions]);

  return {
    dbConnected: history?.db_connected ?? null,
    events,
    error,
  };
}
