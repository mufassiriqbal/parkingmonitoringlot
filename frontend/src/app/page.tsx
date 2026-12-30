"use client";

import { useState } from "react";
import ConnectionBadge from "@/components/ConnectionBadge";
import HistoryTable from "@/components/HistoryTable";
import LiveTrend from "@/components/LiveTrend";
import SlotEditor from "@/components/SlotEditor";
import { useSlotMutationPermission } from "@/components/SlotMutationProvider";
import SlotGrid from "@/components/SlotGrid";
import Totals from "@/components/Totals";
import VideoPanel from "@/components/VideoPanel";
import { useHistory } from "@/hooks/useHistory";
import { useLayout } from "@/hooks/useLayout";
import { useParkingSocket } from "@/hooks/useParkingSocket";

export default function DashboardPage() {
  const { status, transitions, connected, apiError, refreshStatus } =
    useParkingSocket();
  const { layout, error: layoutError, reload: reloadLayout } = useLayout();
  const history = useHistory(transitions, connected);
  const canMutateSlots = useSlotMutationPermission();
  const [editorOpen, setEditorOpen] = useState(false);

  const refreshDashboard = async () => {
    await Promise.all([reloadLayout(), refreshStatus()]);
  };

  return (
    <main className="dashboard">
      <header className="dashboard-header">
        <div>
          <p className="eyebrow">Parking monitoring</p>
          <h1>Lot overview</h1>
        </div>
        <div className="dashboard-actions">
          {canMutateSlots && (
            <button
              className="button-secondary"
              type="button"
              onClick={() => setEditorOpen(true)}
            >
              Configure slots
            </button>
          )}
          <ConnectionBadge connected={connected} />
        </div>
      </header>

      {(apiError || !connected) && (
        <p className="offline-notice" role="status">
          {apiError ?? "API offline or WebSocket reconnecting."} Retrying automatically
          {status ? " — showing the latest received status." : "."}
        </p>
      )}

      <div className="dashboard-grid">
        <div className="dashboard-top">
          <VideoPanel
            layout={layout}
            layoutError={layoutError}
            status={status}
            detections={status?.detections ?? []}
          />
          <div className="totals-stack">
            <Totals status={status} />
          </div>
        </div>
        <LiveTrend status={status} />
        <SlotGrid slots={status?.slots ?? []} />
        <HistoryTable
          dbConnected={history.dbConnected}
          events={history.events}
          error={history.error}
        />
      </div>
      {canMutateSlots && editorOpen && (
        <SlotEditor
          onClose={() => setEditorOpen(false)}
          onSaved={refreshDashboard}
        />
      )}
    </main>
  );
}
