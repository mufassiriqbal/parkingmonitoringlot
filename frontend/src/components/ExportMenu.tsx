"use client";

import { downloadText, formatLocalTimeForExport, toCsv } from "@/lib/export";
import type { HistoryEvent } from "@/lib/types";
import type { ReportRange } from "@/components/RangeSelect";

interface SlotSummaryExportRow {
  slot_id: string;
  current_status: string;
  occupiedMs: number;
}

interface ExportMenuProps {
  events: HistoryEvent[];
  slots: SlotSummaryExportRow[];
  range: ReportRange;
  date: string;
}

const eventColumns = [
  "camera_id",
  "slot_id",
  "old",
  "new",
  "at (UTC)",
  "local_time",
];

function rangeFilename(range: ReportRange): string {
  return range === "all" ? "all-loaded" : range;
}

function formatDuration(milliseconds: number): string {
  const totalMinutes = Math.floor(milliseconds / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  return `${hours}h ${totalMinutes % 60}m`;
}

export default function ExportMenu({ events, slots, range, date }: ExportMenuProps) {
  const disabled = events.length === 0;
  const title = disabled ? "No events available to export" : undefined;
  const filenameRange = rangeFilename(range);
  const eventRows = events.map((event) => ({
    camera_id: event.camera_id,
    slot_id: event.slot_id,
    old: event.old,
    new: event.new,
    "at (UTC)": event.at,
    local_time: formatLocalTimeForExport(event.at),
  }));
  const summaryRows = slots.map((slot) => ({
    slot_id: slot.slot_id,
    current_status: slot.current_status,
    occupied_ms: slot.occupiedMs,
    occupied_time: formatDuration(slot.occupiedMs),
  }));

  const downloadEventsCsv = () => {
    downloadText(
      `parking-events-${filenameRange}-${date}.csv`,
      `\uFEFF${toCsv(eventRows, eventColumns)}`,
      "text/csv",
    );
  };

  const downloadEventsJson = () => {
    const rows = events.map((event) => ({
      ...event,
      local_time: formatLocalTimeForExport(event.at),
    }));
    downloadText(
      `parking-events-${filenameRange}-${date}.json`,
      JSON.stringify(rows, null, 2),
      "application/json",
    );
  };

  const downloadSummaryCsv = () => {
    downloadText(
      `parking-slot-summary-${filenameRange}-${date}.csv`,
      `\uFEFF${toCsv(summaryRows, [
        "slot_id",
        "current_status",
        "occupied_ms",
        "occupied_time",
      ])}`,
      "text/csv",
    );
  };

  return (
    <div className="export-menu">
      <span className="export-action" title={title}>
        <button disabled={disabled} onClick={downloadEventsCsv} title={title} type="button">
          Download events (CSV)
        </button>
      </span>
      <span className="export-action" title={title}>
        <button disabled={disabled} onClick={downloadEventsJson} title={title} type="button">
          Download events (JSON)
        </button>
      </span>
      <span className="export-action" title={title}>
        <button disabled={disabled} onClick={downloadSummaryCsv} title={title} type="button">
          Download slot summary (CSV)
        </button>
      </span>
    </div>
  );
}
