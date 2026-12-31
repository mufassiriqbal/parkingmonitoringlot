"use client";

import { useEffect, useMemo, useState } from "react";
import BarChart from "@/components/charts/BarChart";
import LineChart from "@/components/charts/LineChart";
import ExportMenu from "@/components/ExportMenu";
import RangeSelect, { type ReportRange } from "@/components/RangeSelect";
import { busiestHours, reconstructOccupancy, utilizationPerSlot } from "@/lib/series";
import { formatLocalTimeForExport } from "@/lib/export";
import { fetchHistory } from "@/lib/api";
import { useParkingSocket } from "@/hooks/useParkingSocket";
import type { HistoryEvent, ParkingHistory } from "@/lib/types";

const HISTORY_LIMIT = 500;
const REFRESH_INTERVAL_MS = 60_000;
const SIX_HOURS_MS = 6 * 60 * 60_000;
const ONE_DAY_MS = 24 * 60 * 60_000;
const SEVEN_DAYS_MS = 7 * ONE_DAY_MS;

function axisTime(value: number, range: ReportRange): string {
  const date = new Date(value);
  if (range === "6h" || range === "24h") {
    return date.toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  }
  return date.toLocaleString(undefined, {
    month: range === "all" ? "2-digit" : "short",
    day: "numeric",
    ...(range === "all" ? { year: "2-digit" as const } : {}),
  });
}

function formatDuration(milliseconds: number): string {
  const totalMinutes = Math.floor(milliseconds / 60_000);
  return `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`;
}

function sortNewestFirst(events: HistoryEvent[]): HistoryEvent[] {
  return [...events].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

function localDateStamp(value: number): string {
  const date = new Date(value);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

export default function ReportsPage() {
  const { status } = useParkingSocket();
  const [history, setHistory] = useState<ParkingHistory | null>(null);
  const [historyUnavailable, setHistoryUnavailable] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [range, setRange] = useState<ReportRange>("24h");
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    let inFlight = false;

    const loadHistory = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const nextHistory = await fetchHistory(HISTORY_LIMIT);
        if (active) {
          setHistory(nextHistory);
          setHistoryUnavailable(false);
        }
      } catch {
        if (active) setHistoryUnavailable(true);
      } finally {
        inFlight = false;
        if (active) setHistoryLoading(false);
      }
    };

    void loadHistory();
    const timer = window.setInterval(() => {
      void loadHistory();
    }, REFRESH_INTERVAL_MS);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, []);

  const events = history?.events ?? [];
  const currentSlots = (status?.slots ?? []).map(({ slot_id, status: slotStatus }) => ({
    slot_id,
    status: slotStatus,
  }));
  const loadedEventTimes = events
    .map((event) => Date.parse(event.at))
    .filter((time) => Number.isFinite(time) && time <= nowMs);
  const allLoadedStartMs =
    loadedEventTimes.length > 0 ? Math.min(...loadedEventTimes) : nowMs - ONE_DAY_MS;
  const rangeStartMs =
    range === "6h"
      ? nowMs - SIX_HOURS_MS
      : range === "24h"
        ? nowMs - ONE_DAY_MS
        : range === "7d"
          ? nowMs - SEVEN_DAYS_MS
        : allLoadedStartMs;
  const rangeDurationMs = Math.max(0, nowMs - rangeStartMs);

  const occupancyPoints = useMemo(
    () =>
      status
        ? reconstructOccupancy(currentSlots, events, rangeStartMs, nowMs)
        : [],
    [currentSlots, events, rangeStartMs, nowMs, status],
  );
  const hourlyChanges = useMemo(
    () => busiestHours(events, rangeStartMs, nowMs),
    [events, rangeStartMs, nowMs],
  );
  const slotUtilization = useMemo(
    () => utilizationPerSlot(currentSlots, events, rangeStartMs, nowMs),
    [currentSlots, events, rangeStartMs, nowMs],
  );
  const rangeEvents = useMemo(
    () =>
      events.filter((event) => {
        const at = Date.parse(event.at);
        return Number.isFinite(at) && at >= rangeStartMs && at <= nowMs;
      }),
    [events, rangeStartMs, nowMs],
  );
  const recentEvents = useMemo(
    () => sortNewestFirst(rangeEvents).slice(0, 20),
    [rangeEvents],
  );
  const currentStatuses = new Map(currentSlots.map((slot) => [slot.slot_id, slot.status]));
  const summaryForExport = slotUtilization.map((slot) => ({
    slot_id: slot.slot_id,
    current_status: currentStatuses.get(slot.slot_id) ?? "Unknown",
    occupiedMs: slot.occupiedMs,
    occupancyPercent:
      rangeDurationMs > 0 ? (slot.occupiedMs / rangeDurationMs) * 100 : 0,
  }));
  const peakPoint = occupancyPoints.reduce<(typeof occupancyPoints)[number] | null>(
    (peak, point) => (!peak || point.occupied > peak.occupied ? point : peak),
    null,
  );
  const totalOccupiedMs = slotUtilization.reduce((total, slot) => total + slot.occupiedMs, 0);
  const averageOccupancyPercent =
    currentSlots.length > 0 && rangeDurationMs > 0
      ? (totalOccupiedMs / (currentSlots.length * rangeDurationMs)) * 100
      : null;
  const busiestHour = hourlyChanges.reduce<{ hour: number; changes: number } | null>(
    (peak, hour) =>
      hour.changes > 0 && (!peak || hour.changes > peak.changes) ? hour : peak,
    null,
  );
  const reportSummary = {
    peakOccupied: peakPoint?.occupied ?? null,
    peakTime: peakPoint ? axisTime(peakPoint.t, range) : null,
    averageOccupancyPercent,
    busiestHour: busiestHour ? `${String(busiestHour.hour).padStart(2, "0")}:00` : null,
    totalChanges: rangeEvents.length,
    currentOccupied: status?.occupied ?? null,
    totalSlots: status?.total ?? null,
  };
  const busiestBars = hourlyChanges.map(({ hour, changes }) => ({
    label: hour % 3 === 0 ? String(hour).padStart(2, "0") : "",
    value: changes,
  }));
  const utilizationBars = [...slotUtilization]
    .sort(
      (a, b) =>
        b.occupiedMs - a.occupiedMs ||
        a.slot_id.localeCompare(b.slot_id, undefined, { numeric: true }),
    )
    .map(({ slot_id, occupiedMs }) => ({ label: slot_id, value: occupiedMs }));

  return (
    <main className="dashboard reports-page">
      <header className="dashboard-header reports-header">
        <div>
          <p className="eyebrow">Reports</p>
          <h1>Occupancy and activity</h1>
        </div>
        <RangeSelect value={range} onChange={setRange} />
      </header>

      {historyUnavailable && (
        <p className="offline-notice" role="status">
          History unavailable
        </p>
      )}

      <section
        className="report-summary-grid"
        aria-label="Selected range summary"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
          gap: "var(--space-2)",
        }}
      >
        {[
          {
            label: "Peak occupied",
            value: peakPoint ? String(peakPoint.occupied) : "—",
            detail: peakPoint ? axisTime(peakPoint.t, range) : "Waiting for data",
            color: "#2dd4bf",
            tint: "rgb(45 212 191 / 6%)",
          },
          {
            label: "Average occupancy",
            value:
              averageOccupancyPercent === null
                ? "—"
                : `${averageOccupancyPercent.toFixed(1)}%`,
            detail: "Selected range",
            color: "#818cf8",
            tint: "rgb(129 140 248 / 6%)",
          },
          {
            label: "Busiest hour",
            value: reportSummary.busiestHour ?? "—",
            detail: busiestHour ? `${busiestHour.changes} changes` : "No changes yet",
            color: "#fbbf24",
            tint: "rgb(251 191 36 / 6%)",
          },
          {
            label: "Total changes",
            value: String(rangeEvents.length),
            detail: "Selected range",
            color: "#38bdf8",
            tint: "rgb(56 189 248 / 6%)",
          },
          {
            label: "Currently occupied",
            value:
              status === null
                ? "—"
                : `${status.occupied} / ${status.total}`,
            detail: "Spaces occupied / total",
            color: "#fb7185",
            tint: "rgb(251 113 133 / 6%)",
          },
        ].map((card) => (
          <article
            className="report-summary-card"
            key={card.label}
            style={{
              minWidth: 0,
              border: "1px solid var(--border)",
              borderTop: `3px solid ${card.color}`,
              borderRadius: "var(--radius-tile, 12px)",
              padding: "var(--space-3)",
              background: card.tint,
            }}
          >
            <p
              style={{
                margin: 0,
                color: "var(--muted)",
                fontSize: "11px",
                fontWeight: 700,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
              }}
            >
              {card.label}
            </p>
            <strong
              className="mono-value"
              style={{
                display: "block",
                marginTop: "var(--space-2)",
                color: "var(--text)",
                fontSize: "clamp(1.25rem, 3vw, 1.75rem)",
                lineHeight: 1.15,
              }}
            >
              {card.value}
            </strong>
            <span
              style={{
                display: "block",
                marginTop: "var(--space-1)",
                color: "var(--muted)",
                fontSize: "0.75rem",
              }}
            >
              {card.detail}
            </span>
          </article>
        ))}
      </section>

      <section className="panel report-panel" aria-labelledby="occupancy-heading">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">Occupancy</p>
            <h2 id="occupancy-heading">Occupancy over time</h2>
          </div>
          <span className="report-current mono-value">
            Current: {status ? status.occupied : "—"}
          </span>
        </div>
        <LineChart
          points={occupancyPoints.map((point) => ({ x: point.t, y: point.occupied }))}
          height={280}
          yLabel="Occupied"
          xFormat={(value) => axisTime(value, range)}
          capacity={status?.total}
          loading={historyLoading || !status}
        />
      </section>

      <div className="panel-grid">
        <section className="panel report-panel" aria-labelledby="busy-hours-heading">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Activity</p>
              <h2 id="busy-hours-heading">Busiest hours</h2>
            </div>
          </div>
          <BarChart
            bars={busiestBars}
            orientation="vertical"
            loading={historyLoading}
          />
        </section>

        <section className="panel report-panel" aria-labelledby="utilization-heading">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">By slot</p>
              <h2 id="utilization-heading">Slot utilization</h2>
            </div>
          </div>
          <BarChart
            bars={utilizationBars}
            orientation="horizontal"
            valueFormat={formatDuration}
            scaleMax={rangeDurationMs}
            loading={historyLoading || !status}
          />
        </section>
      </div>

      <section className="panel report-panel" aria-labelledby="export-heading">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">Data</p>
            <h2 id="export-heading">Export</h2>
          </div>
        </div>
        <ExportMenu
          events={rangeEvents}
          slots={summaryForExport}
          range={range}
          date={localDateStamp(nowMs)}
          summary={reportSummary}
        />
      </section>

      <section className="panel report-panel" aria-labelledby="recent-events-heading">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">Events</p>
            <h2 id="recent-events-heading">Recent activity</h2>
          </div>
        </div>
        {!historyLoading && !historyUnavailable && events.length < HISTORY_LIMIT && (
          <p className="subtle-text report-note">
            Showing the most recent {events.length} events loaded.
          </p>
        )}
        <div className="table-scroll">
          <table className="report-events-table">
            <thead>
              <tr>
                <th scope="col">Local time</th>
                <th scope="col">Slot</th>
                <th scope="col">Change</th>
              </tr>
            </thead>
            <tbody>
              {recentEvents.length === 0 ? (
                <tr>
                  <td className="empty-state" colSpan={3}>
                    {historyLoading ? "Loading history..." : "No changes in this range."}
                  </td>
                </tr>
              ) : (
                recentEvents.map((event, index) => (
                  <tr key={`${event.camera_id}-${event.slot_id}-${event.at}-${index}`}>
                    <td className="mono-time">{formatLocalTimeForExport(event.at)}</td>
                    <td className="mono-id">{event.slot_id}</td>
                    <td>
                      <span
                        className={`event-state ${
                          event.new === "occupied" ? "is-occupied" : "is-vacant"
                        }`}
                      >
                        {event.old} <span aria-hidden="true">→</span> {event.new}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
