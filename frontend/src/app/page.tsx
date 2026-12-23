"use client";

import ConnectionBadge from "@/components/ConnectionBadge";
import HistoryTable from "@/components/HistoryTable";
import SlotGrid from "@/components/SlotGrid";
import Totals from "@/components/Totals";
import VideoPanel from "@/components/VideoPanel";
import { useHistory } from "@/hooks/useHistory";
import { useLayout } from "@/hooks/useLayout";
import { useParkingSocket } from "@/hooks/useParkingSocket";

export default function DashboardPage() {
  const { status, transitions, connected, apiError } = useParkingSocket();
  const { layout, error: layoutError } = useLayout();
  const history = useHistory(transitions);

  return (
    <main className="dashboard">
      <header className="dashboard-header">
        <div>
          <p className="eyebrow">Parking monitoring</p>
          <h1>Live dashboard</h1>
        </div>
        <ConnectionBadge connected={connected} />
      </header>

      {(apiError || !connected) && (
        <p className="offline-notice" role="status">
          {apiError ?? "API offline or WebSocket reconnecting."} Retrying automatically
          {status ? " — showing the latest received status." : "."}
        </p>
      )}

      <div className="dashboard-grid">
        <VideoPanel
          layout={layout}
          layoutError={layoutError}
          status={status}
          detections={status?.detections ?? []}
        />
        <Totals status={status} />
        <SlotGrid slots={status?.slots ?? []} />
        <HistoryTable
          dbConnected={history.dbConnected}
          events={history.events}
          error={history.error}
        />
      </div>
    </main>
  );
}
