import type { Detection, Layout, ParkingStatus } from "@/lib/types";

interface VideoOverlayProps {
  layout: Layout | null;
  status: ParkingStatus | null;
  detections: Detection[];
}

function detectionColor(className: string): string {
  switch (className.toLowerCase()) {
    case "car":
      return "#20c783";
    case "bike":
      return "#ff9f43";
    case "free":
      return "#a7b0be";
    default:
      return "#a7b0be";
  }
}

export default function VideoOverlay({
  layout,
  status,
  detections,
}: VideoOverlayProps) {
  const liveFrame = status?.frame;
  const frame =
    liveFrame && liveFrame.width > 0 && liveFrame.height > 0
      ? liveFrame
      : layout?.frame;
  if (!layout || !frame || frame.width < 1 || frame.height < 1) return null;

  const scaleX = frame.width / layout.frame.width;
  const scaleY = frame.height / layout.frame.height;
  const slotStatuses = new Map(
    (status?.slots ?? []).map((slot) => [slot.slot_id, slot.status]),
  );
  const strokeWidth = Math.max(2, frame.width / 640);
  const fontSize = Math.max(14, frame.width / 64);

  return (
    <svg
      className="video-overlay"
      viewBox={`0 0 ${frame.width} ${frame.height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
      }}
    >
      {status &&
        layout.slots.map((slot) => {
          const color = slotStatuses.get(slot.slot_id) === "occupied" ? "#fb6473" : "#20c783";
          const points = slot.points
            .map(([x, y]) => `${x * scaleX},${y * scaleY}`)
            .join(" ");
          const center = slot.points.reduce(
            (total, [x, y]) => ({
              x: total.x + (x * scaleX) / slot.points.length,
              y: total.y + (y * scaleY) / slot.points.length,
            }),
            { x: 0, y: 0 },
          );
          return (
            <g key={slot.slot_id}>
              <polygon
                points={points}
                fill={color}
                fillOpacity="0.14"
                stroke={color}
                strokeWidth={strokeWidth}
                strokeLinejoin="round"
              />
              <text
                x={center.x}
                y={center.y}
                textAnchor="middle"
                dominantBaseline="middle"
                fill="#ffffff"
                stroke="#0b1120"
                strokeWidth={Math.max(3, strokeWidth * 2)}
                style={{ paintOrder: "stroke", fontSize, fontWeight: 700 }}
              >
                {slot.slot_id}
              </text>
            </g>
          );
        })}
      {detections.map((detection, index) => {
        const color = detectionColor(detection.class_name);
        const label = `${detection.class_name} ${Math.round(detection.confidence * 100)}%`;
        const labelY = Math.max(fontSize, detection.y1 - strokeWidth);
        return (
          <g key={`${detection.class_name}-${detection.x1}-${detection.y1}-${index}`}>
            <rect
              x={detection.x1}
              y={detection.y1}
              width={Math.max(0, detection.x2 - detection.x1)}
              height={Math.max(0, detection.y2 - detection.y1)}
              fill={color}
              fillOpacity="0.06"
              stroke={color}
              strokeWidth={strokeWidth}
            />
            <text
              x={detection.x1}
              y={labelY}
              fill={color}
              stroke="#0b1120"
              strokeWidth={Math.max(3, strokeWidth * 2)}
              style={{ paintOrder: "stroke", fontSize, fontWeight: 700 }}
            >
              {label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
