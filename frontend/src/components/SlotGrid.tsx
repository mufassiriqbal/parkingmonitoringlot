"use client";

import { useEffect, useState } from "react";
import type { ParkingSlot } from "@/lib/types";

interface SlotGridProps {
  slots: ParkingSlot[];
}

function confirmedTime(value: ParkingSlot["confirmed_since"]): number | null {
  if (typeof value === "number") {
    return value < 1_000_000_000_000 ? value * 1000 : value;
  }
  if (typeof value === "string") {
    const numeric = Number(value);
    if (value.trim() !== "" && Number.isFinite(numeric)) {
      return numeric < 1_000_000_000_000 ? numeric * 1000 : numeric;
    }
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function elapsedLabel(since: number | null, now: number): string {
  if (since === null) return "Duration unavailable";
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${remainingSeconds}s`;
  return `${remainingSeconds}s`;
}

export default function SlotGrid({ slots }: SlotGridProps) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const orderedSlots = [...slots].sort((a, b) =>
    a.slot_id.localeCompare(b.slot_id, undefined, { numeric: true }),
  );

  return (
    <section className="panel slots-panel" aria-labelledby="slots-heading">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Parking lot</p>
          <h2 id="slots-heading">Parking slots</h2>
        </div>
        <span className="subtle-text">{slots.length} spaces</span>
      </div>
      {orderedSlots.length === 0 ? (
        <p className="empty-state">Waiting for parking status...</p>
      ) : (
        <div className="slot-grid responsive-slot-grid">
          {orderedSlots.map((slot) => (
            <button
              className={`slot-card ${slot.status}`}
              key={slot.slot_id}
              type="button"
              aria-label={`${slot.slot_id}: ${slot.status}`}
            >
              <span className="slot-id mono-id">{slot.slot_id}</span>
              <span className="slot-status">{slot.status}</span>
              <span className="slot-duration mono-value">
                {elapsedLabel(confirmedTime(slot.confirmed_since), now)}
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
