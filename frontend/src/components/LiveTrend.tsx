"use client";

import LineChart from "@/components/charts/LineChart";
import useLiveTrend from "@/hooks/useLiveTrend";

interface LiveTrendProps {
  status: { occupied: number } | null;
}

function formatLocalTime(value: number): string {
  return new Date(value).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

export default function LiveTrend({ status }: LiveTrendProps) {
  const points = useLiveTrend(status);
  const peak = points.reduce(
    (value, point) => Math.max(value, point.occupied),
    status?.occupied ?? 0,
  );
  const chartPoints = points.map((point) => ({ x: point.t, y: point.occupied }));

  return (
    <section className="panel live-trend-panel" aria-labelledby="live-trend-heading">
      <div className="panel-heading trend-heading">
        <div>
          <p className="eyebrow">Live trend</p>
          <h2 id="live-trend-heading">Occupied, last hour</h2>
        </div>
        <div className="trend-values">
          <span>
            <small>Now</small>
            <strong className="mono-value">{status ? status.occupied : "—"}</strong>
          </span>
          <span>
            <small>60m peak</small>
            <strong className="mono-value">{status ? peak : "—"}</strong>
          </span>
        </div>
      </div>
      <LineChart
        points={chartPoints}
        height={170}
        yLabel="Slots"
        xFormat={formatLocalTime}
      />
    </section>
  );
}
