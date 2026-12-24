"use client";

import { useState } from "react";
import type { HistoryEvent } from "@/lib/types";

interface HistoryTableProps {
  dbConnected: boolean | null;
  events: HistoryEvent[];
  error: string | null;
}

function localTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  const time = date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (isToday) return time;

  const dateLabel = date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return `${dateLabel} ${time}`;
}

export default function HistoryTable({ dbConnected, events, error }: HistoryTableProps) {
  const [showAll, setShowAll] = useState(false);
  const orderedEvents = events
    .map((event, index) => ({
      event,
      index,
      timestamp: new Date(event.at).getTime(),
    }))
    .sort((a, b) => {
      const aTime = Number.isNaN(a.timestamp) ? Number.NEGATIVE_INFINITY : a.timestamp;
      const bTime = Number.isNaN(b.timestamp) ? Number.NEGATIVE_INFINITY : b.timestamp;
      return bTime - aTime || b.index - a.index;
    });
  const summary = new Map<
    string,
    { status: string; changes: number; lastChange: string; timestamp: number; index: number }
  >();

  for (const { event, index, timestamp } of orderedEvents) {
    const current = summary.get(event.slot_id);
    if (!current) {
      summary.set(event.slot_id, {
        status: event.new,
        changes: 1,
        lastChange: event.at,
        timestamp,
        index,
      });
    } else {
      current.changes += 1;
      const currentTime = Number.isNaN(current.timestamp)
        ? Number.NEGATIVE_INFINITY
        : current.timestamp;
      const eventTime = Number.isNaN(timestamp) ? Number.NEGATIVE_INFINITY : timestamp;
      if (eventTime > currentTime || (eventTime === currentTime && index > current.index)) {
        current.status = event.new;
        current.lastChange = event.at;
        current.timestamp = timestamp;
        current.index = index;
      }
    }
  }

  const sortedSummary = [...summary.entries()].sort(([slotA], [slotB]) =>
    slotA.localeCompare(slotB, undefined, { numeric: true, sensitivity: "base" }),
  );
  const visibleEvents = showAll ? orderedEvents : orderedEvents.slice(0, 10);

  return (
    <section className="panel history-panel" aria-labelledby="history-heading">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Parking activity</p>
          <h2 id="history-heading">Parking history</h2>
        </div>
        {dbConnected === false && <span className="text-bad">Database not connected</span>}
      </div>
      {error && <p className="error-text">{error}</p>}
      <section className="history-section" aria-labelledby="slot-summary-heading">
        <div className="history-section-heading">
          <h3 id="slot-summary-heading">Slot summary</h3>
        </div>
        <div className="table-scroll">
          <table className="history-summary-table">
            <thead>
              <tr>
                <th scope="col">Slot</th>
                <th scope="col">Current status</th>
                <th className="numeric-column" scope="col">
                  Changes
                </th>
                <th scope="col">Last change</th>
              </tr>
            </thead>
            <tbody>
              {sortedSummary.map(([slotId, slotSummary]) => (
                <tr key={slotId}>
                  <td className="mono-id">{slotId}</td>
                  <td>
                    <span
                      className={`event-state ${
                        slotSummary.status === "occupied" ? "is-occupied" : "is-vacant"
                      }`}
                    >
                      {slotSummary.status}
                    </span>
                  </td>
                  <td className="numeric-column mono-value">{slotSummary.changes}</td>
                  <td className="mono-time">{localTime(slotSummary.lastChange)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="history-section" aria-labelledby="recent-activity-heading">
        <div className="history-section-heading">
          <h3 id="recent-activity-heading">Recent activity</h3>
          {events.length > 10 && (
            <button
              className="button-secondary history-toggle"
              type="button"
              onClick={() => setShowAll((expanded) => !expanded)}
              aria-expanded={showAll}
            >
              {showAll ? "Show less" : "Show all"}
            </button>
          )}
        </div>
        {visibleEvents.length === 0 ? (
          <p className="empty-state">No changes recorded yet.</p>
        ) : (
          <ul className="activity-list">
            {visibleEvents.map(({ event, index }) => (
              <li key={`${event.camera_id}-${event.slot_id}-${event.at}-${index}`}>
                <time className="mono-time" dateTime={event.at}>
                  {localTime(event.at)}
                </time>
                <span className="activity-slot mono-id">{event.slot_id}</span>
                <span
                  className={`event-state ${
                    event.new === "occupied" ? "is-occupied" : "is-vacant"
                  }`}
                >
                  {event.old} <span aria-hidden="true">→</span> {event.new}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
