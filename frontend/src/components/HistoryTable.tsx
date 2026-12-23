import type { HistoryEvent } from "@/lib/types";

interface HistoryTableProps {
  dbConnected: boolean | null;
  events: HistoryEvent[];
  error: string | null;
}

function localTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export default function HistoryTable({ dbConnected, events, error }: HistoryTableProps) {
  return (
    <section className="panel history-panel" aria-labelledby="history-heading">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Recent activity</p>
          <h2 id="history-heading">Parking history</h2>
        </div>
        {dbConnected === false && <span className="text-bad">Database not connected</span>}
      </div>
      {error && <p className="error-text">{error}</p>}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Slot</th>
              <th scope="col">Change</th>
              <th scope="col">Local time</th>
            </tr>
          </thead>
          <tbody>
            {events.length === 0 ? (
              <tr>
                <td colSpan={3} className="empty-state">
                  No recent parking events
                </td>
              </tr>
            ) : (
              events.map((event, index) => (
                <tr key={`${event.camera_id}-${event.slot_id}-${event.at}-${index}`}>
                  <td>{event.slot_id}</td>
                  <td>
                    <span className={`event-state ${event.new === "occupied" ? "is-occupied" : "is-vacant"}`}>
                      {event.old} <span aria-hidden="true">→</span> {event.new}
                    </span>
                  </td>
                  <td>{localTime(event.at)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
