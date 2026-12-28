"use client";

import { useEffect, useRef, useState } from "react";
import type { OccupancyPoint } from "@/lib/series";

const SAMPLE_INTERVAL_MS = 5000;
const WINDOW_MS = 60 * 60 * 1000;

interface LiveStatus {
  occupied: number;
}

export default function useLiveTrend(status: LiveStatus | null): OccupancyPoint[] {
  const [points, setPoints] = useState<OccupancyPoint[]>([]);
  const latestStatusRef = useRef<LiveStatus | null>(status);
  const lastSampleAtRef = useRef<number | null>(null);

  const sample = (currentStatus: LiveStatus) => {
    const now = Date.now();
    if (
      lastSampleAtRef.current !== null &&
      now - lastSampleAtRef.current < SAMPLE_INTERVAL_MS
    ) {
      return;
    }

    lastSampleAtRef.current = now;
    setPoints((current) => [
      ...current.filter((point) => point.t >= now - WINDOW_MS),
      { t: now, occupied: currentStatus.occupied },
    ]);
  };

  useEffect(() => {
    latestStatusRef.current = status;
    if (status) sample(status);
  }, [status]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const currentStatus = latestStatusRef.current;
      if (currentStatus) sample(currentStatus);
    }, SAMPLE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, []);

  return points;
}
