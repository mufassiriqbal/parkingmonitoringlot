"use client";

import { useRef } from "react";
import VideoOverlay from "@/components/VideoOverlay";
import { useLiveKitVideo } from "@/hooks/useLiveKitVideo";
import type { Detection, Layout, ParkingStatus } from "@/lib/types";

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
  const videoRef = useRef<HTMLVideoElement>(null);
  const { state, error } = useLiveKitVideo(videoRef);
  const frame =
    status?.frame.width && status.frame.height
      ? status.frame
      : layout?.frame;

  return (
    <section className="panel video-panel" aria-labelledby="video-heading">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Live camera</p>
          <h2 id="video-heading">Camera feed</h2>
        </div>
        <span className="video-state">{state}</span>
      </div>
      <div
        className="video-frame"
        style={{ aspectRatio: frame ? `${frame.width} / ${frame.height}` : "16 / 9" }}
      >
        <video ref={videoRef} autoPlay playsInline muted aria-label="Live parking camera" />
        <VideoOverlay layout={layout} status={status} detections={detections} />
        {state !== "connected" && (
          <p className="video-placeholder">
            {state === "connecting" ? "Connecting to LiveKit..." : "Video offline"}
          </p>
        )}
      </div>
      {layoutError && <p className="error-text video-error">{layoutError}</p>}
      {error && (
        <p id="video-error" className="error-text video-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
