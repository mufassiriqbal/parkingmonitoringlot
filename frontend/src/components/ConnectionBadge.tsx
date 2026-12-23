interface ConnectionBadgeProps {
  connected: boolean;
}

export default function ConnectionBadge({ connected }: ConnectionBadgeProps) {
  return (
    <span className={`connection-badge ${connected ? "is-live" : "is-reconnecting"}`}>
      <span className="connection-dot" aria-hidden="true" />
      {connected ? "Live" : "Reconnecting..."}
    </span>
  );
}
