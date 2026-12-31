"use client";

import { useEffect, useRef, useState } from "react";
import { downloadText, formatLocalTimeForExport, toCsv } from "@/lib/export";
import type { HistoryEvent } from "@/lib/types";
import type { ReportRange } from "@/components/RangeSelect";

interface SlotSummaryExportRow {
  slot_id: string;
  current_status: string;
  occupiedMs: number;
  occupancyPercent?: number;
}

export interface ReportSummary {
  peakOccupied: number | null;
  peakTime: string | null;
  averageOccupancyPercent: number | null;
  busiestHour: string | null;
  totalChanges: number;
  currentOccupied: number | null;
  totalSlots: number | null;
}

interface ExportMenuProps {
  events: HistoryEvent[];
  slots: SlotSummaryExportRow[];
  range: ReportRange;
  date: string;
  summary?: ReportSummary;
}

const EMPTY_REPORT_SUMMARY: ReportSummary = {
  peakOccupied: null,
  peakTime: null,
  averageOccupancyPercent: null,
  busiestHour: null,
  totalChanges: 0,
  currentOccupied: null,
  totalSlots: null,
};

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

type ExportKey = "events-csv" | "events-json" | "slots-csv" | "summary-csv";

export default function ExportMenu({
  events,
  slots,
  range,
  date,
  summary = EMPTY_REPORT_SUMMARY,
}: ExportMenuProps) {
  const [feedback, setFeedback] = useState<Partial<Record<ExportKey, string>>>({});
  const feedbackTimers = useRef<Partial<Record<ExportKey, number>>>({});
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
    utilization_percent: `${(slot.occupancyPercent ?? 0).toFixed(1)}%`,
    slot_id: slot.slot_id,
    current_status: slot.current_status,
    occupied_ms: slot.occupiedMs,
    occupied_time: formatDuration(slot.occupiedMs),
  }));

  const reportRows: Record<string, string | number>[] = [
    {
      record_type: "summary",
      metric: "Peak occupied",
      value: summary.peakOccupied ?? "",
      time: summary.peakTime ?? "",
    },
    {
      record_type: "summary",
      metric: "Average occupancy",
      value:
        summary.averageOccupancyPercent === null
          ? ""
          : `${summary.averageOccupancyPercent.toFixed(1)}%`,
      time: "",
    },
    {
      record_type: "summary",
      metric: "Busiest hour",
      value: summary.busiestHour ?? "",
      time: "",
    },
    { record_type: "summary", metric: "Total changes", value: summary.totalChanges, time: "" },
    {
      record_type: "summary",
      metric: "Currently occupied / total",
      value:
        summary.currentOccupied === null || summary.totalSlots === null
          ? ""
          : `${summary.currentOccupied} / ${summary.totalSlots}`,
      time: "",
    },
    ...slots.map((slot) => ({
      record_type: "slot",
      metric: "Slot utilization",
      value: `${(slot.occupancyPercent ?? 0).toFixed(1)}%`,
      time: formatDuration(slot.occupiedMs),
      slot_id: slot.slot_id,
      current_status: slot.current_status,
      occupied_ms: slot.occupiedMs,
      occupied_time: formatDuration(slot.occupiedMs),
      utilization_percent: `${(slot.occupancyPercent ?? 0).toFixed(1)}%`,
    })),
  ];

  useEffect(
    () => () => {
      Object.values(feedbackTimers.current).forEach((timer) => {
        if (timer !== undefined) window.clearTimeout(timer);
      });
    },
    [],
  );

  const runDownload = (key: ExportKey, action: () => void) => {
    const activeTimer = feedbackTimers.current[key];
    if (activeTimer !== undefined) window.clearTimeout(activeTimer);
    try {
      action();
      setFeedback((current) => ({ ...current, [key]: "Downloaded" }));
    } catch {
      setFeedback((current) => ({ ...current, [key]: "Download failed" }));
    }
    feedbackTimers.current[key] = window.setTimeout(() => {
      setFeedback((current) => ({ ...current, [key]: undefined }));
      delete feedbackTimers.current[key];
    }, 2000);
  };

  const downloadEventsCsv = () => {
    downloadText(
      `parking-events-${filenameRange}-${date}.csv`,
      toCsv(eventRows, eventColumns),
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
      toCsv(summaryRows, [
        "slot_id",
        "current_status",
        "occupied_ms",
        "occupied_time",
        "utilization_percent",
      ]),
      "text/csv",
    );
  };

  const downloadReportCsv = () => {
    downloadText(
      `parking-summary-${filenameRange}-${date}.csv`,
      toCsv(reportRows, [
        "record_type",
        "metric",
        "value",
        "time",
        "slot_id",
        "current_status",
        "occupied_ms",
        "occupied_time",
        "utilization_percent",
      ]),
      "text/csv",
    );
  };

  const downloads: {
    key: ExportKey;
    label: string;
    disabled: boolean;
    onDownload: () => void;
  }[] = [
    {
      key: "events-csv",
      label: "Download events (CSV)",
      disabled: events.length === 0,
      onDownload: downloadEventsCsv,
    },
    {
      key: "events-json",
      label: "Download events (JSON)",
      disabled: events.length === 0,
      onDownload: downloadEventsJson,
    },
    {
      key: "slots-csv",
      label: "Download slot summary (CSV)",
      disabled: slots.length === 0,
      onDownload: downloadSummaryCsv,
    },
    {
      key: "summary-csv",
      label: "Download summary report (CSV)",
      disabled: events.length === 0 && slots.length === 0,
      onDownload: downloadReportCsv,
    },
  ];

  return (
    <div className="export-menu">
      {downloads.map(({ key, label, disabled, onDownload }) => {
        const title = disabled ? "No data in this range" : undefined;
        return (
          <span className="export-action" key={key} title={title}>
            <button
              disabled={disabled}
              onClick={() => runDownload(key, onDownload)}
              title={title}
              type="button"
            >
              {label}
            </button>
            <span className="export-feedback" aria-live="polite" role="status">
              {feedback[key] ?? ""}
            </span>
          </span>
        );
      })}
    </div>
  );
}
