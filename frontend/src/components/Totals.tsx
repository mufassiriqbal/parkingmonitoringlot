import type { ParkingStatus } from "@/lib/types";

interface TotalsProps {
  status: ParkingStatus | null;
}

function displayNumber(value: number | null | undefined, suffix = ""): string {
  return typeof value === "number" && Number.isFinite(value) ? `${Math.round(value)}${suffix}` : "—";
}

export default function Totals({ status }: TotalsProps) {
  const values = [
    { label: "Occupied", value: status?.occupied ?? "—", className: "occupied-total" },
    { label: "Vacant", value: status?.vacant ?? "—", className: "vacant-total" },
    { label: "Total slots", value: status?.total ?? "—", className: "" },
  ];

  return (
    <section className="panel totals-panel" aria-labelledby="totals-heading">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Current totals</p>
          <h2 id="totals-heading">Counts</h2>
        </div>
      </div>
      <div className="totals-grid">
        {values.map((item) => (
          <div className={`total-card ${item.className}`} key={item.label}>
            <span>{item.label}</span>
            <strong className="metric-value">{item.value}</strong>
          </div>
        ))}
      </div>
      <dl className="camera-details">
        <div>
          <dt>Camera</dt>
          <dd className={`camera-value ${status?.camera.connected ? "text-good" : "text-bad"}`}>
            {status ? (status.camera.connected ? "Connected" : "Disconnected") : "—"}
          </dd>
        </div>
        <div>
          <dt>Frame age</dt>
          <dd className="camera-value mono-value">
            {displayNumber(status?.camera.frame_age_ms, " ms")}
          </dd>
        </div>
        <div>
          <dt>Inference</dt>
          <dd className="camera-value mono-value">
            {displayNumber(status?.inference_ms, " ms")}
          </dd>
        </div>
      </dl>
    </section>
  );
}
