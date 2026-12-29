"use client";

import { useEffect, useRef, useState } from "react";
import VideoOverlay from "@/components/VideoOverlay";
import { useLiveKitVideo } from "@/hooks/useLiveKitVideo";
import { fetchSnapshotUrl } from "@/lib/api";
import type { Detection, Layout, ParkingStatus } from "@/lib/types";

interface VideoPanelProps {
  layout: Layout | null;
  layoutError: string | null;
  status: ParkingStatus | null;
  detections: Detection[];
}

const SNAPSHOT_REFRESH_MS = 10_000;

export default function VideoPanel({
  layout,
  layoutError,
  status,
  detections,
}: VideoPanelProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const { state, error } = useLiveKitVideo(videoRef);
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(null);
  const [snapshotFailed, setSnapshotFailed] = useState(false);

  useEffect(() => {
    if (state !== "offline") {
      setSnapshotUrl(null);
      setSnapshotFailed(false);
      return;
    }
    let cancelled = false;
    let timer: number | undefined;
    const refresh = () => {
      if (cancelled) return;
      setSnapshotFailed(false);
      setSnapshotUrl(fetchSnapshotUrl());
    };
    refresh();
    timer = window.setInterval(refresh, SNAPSHOT_REFRESH_MS);
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [state]);

  const statusClass =
    state === "connected"
      ? " is-live"
      : state === "connecting" || error
        ? " is-reconnecting"
        : "";
  const showSnapshot = state === "offline" && Boolean(snapshotUrl) && !snapshotFailed;

  return (
    <section className="panel video-panel" aria-labelledby="video-heading">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Live camera</p>
          <h2 id="video-heading">Camera feed</h2>
        </div>
        <span className={`video-state${statusClass}`}>
          {state === "connected" ? "LIVE" : state}
        </span>
      </div>
      <div className="video-frame">
        <span className="video-corner video-corner-tl" aria-hidden="true" />
        <span className="video-corner video-corner-tr" aria-hidden="true" />
        <span className="video-corner video-corner-bl" aria-hidden="true" />
        <span className="video-corner video-corner-br" aria-hidden="true" />
        <video ref={videoRef} autoPlay playsInline muted aria-label="Live parking camera" />
        {showSnapshot && (
          <img
            className="video-snapshot"
            src={snapshotUrl ?? undefined}
            alt="Latest parking camera snapshot"
            onError={() => setSnapshotFailed(true)}
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "contain",
            }}
          />
        )}
        <VideoOverlay layout={layout} status={status} detections={detections} />
        {state !== "connected" &&
          (showSnapshot ? (
            <div
              className="video-snapshot-badge"
              role="status"
              style={{
                position: "absolute",
                zIndex: 2,
                right: 14,
                bottom: 14,
                display: "flex",
                flexDirection: "column",
                gap: "0.25rem",
                padding: "0.5rem 0.75rem",
                border: "1px solid rgba(245, 158, 11, 0.35)",
                borderRadius: 10,
                background: "rgba(6, 9, 17, 0.82)",
                textAlign: "right",
              }}
            >
              <span
                className="video-snapshot-title"
                style={{
                  color: "var(--warning)",
                  fontFamily: "var(--font-mono)",
                  fontSize: "0.6875rem",
                  fontWeight: 700,
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                }}
              >
                Snapshot · Video offline
              </span>
              <span
                className="video-snapshot-status"
                style={{
                  color: "var(--muted)",
                  fontFamily: "var(--font-mono)",
                  fontSize: "0.625rem",
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                }}
              >
                Reconnecting with backoff
              </span>
            </div>
          ) : (
            <div className="video-placeholder" role="status">
              <span className="video-placeholder-title">
                {state === "connecting" ? "Connecting to LiveKit..." : "Video offline"}
              </span>
              <span className="video-placeholder-status">
                {state === "connecting" ? "Establishing stream" : "Reconnecting automatically"}
              </span>
            </div>
          ))}
      </div>
      {(layoutError || error) && (
        <div className="video-status-footer">
          {layoutError && <p className="error-text video-error">{layoutError}</p>}
          {error && (
            <p id="video-error" className="error-text video-error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
