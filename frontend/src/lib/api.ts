import type { HistoryEvent, Layout, ParkingHistory, ParkingStatus } from "./types";

function localUrl(value: string | undefined, variable: string, protocol: string): URL {
  if (!value) {
    throw new Error(`${variable} is not configured.`);
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${variable} must be a valid localhost URL.`);
  }

  if (url.protocol !== protocol || url.hostname !== "localhost") {
    throw new Error(`${variable} must use ${protocol}//localhost.`);
  }
  return url;
}

function apiUrl(): URL {
  return localUrl(process.env.NEXT_PUBLIC_API_URL, "NEXT_PUBLIC_API_URL", "http:");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isHistoryEvent(value: unknown): value is HistoryEvent {
  return (
    isRecord(value) &&
    typeof value.camera_id === "string" &&
    typeof value.slot_id === "string" &&
    typeof value.old === "string" &&
    typeof value.new === "string" &&
    typeof value.at === "string"
  );
}

function isFrame(value: unknown): value is Layout["frame"] {
  return (
    isRecord(value) &&
    typeof value.width === "number" &&
    typeof value.height === "number"
  );
}

function isLayout(value: unknown): value is Layout {
  return (
    isRecord(value) &&
    isFrame(value.frame) &&
    Array.isArray(value.slots) &&
    value.slots.every(
      (slot) =>
        isRecord(slot) &&
        typeof slot.slot_id === "string" &&
        Array.isArray(slot.points) &&
        slot.points.every(
          (point) =>
            Array.isArray(point) &&
            point.length === 2 &&
            typeof point[0] === "number" &&
            typeof point[1] === "number",
        ),
    )
  );
}

function isDetection(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.class_name === "string" &&
    typeof value.confidence === "number" &&
    typeof value.x1 === "number" &&
    typeof value.y1 === "number" &&
    typeof value.x2 === "number" &&
    typeof value.y2 === "number"
  );
}

function isParkingStatus(value: unknown): value is ParkingStatus {
  if (
    !isRecord(value) ||
    !isRecord(value.camera) ||
    !isFrame(value.frame) ||
    !Array.isArray(value.detections) ||
    !value.detections.every(isDetection) ||
    !Array.isArray(value.slots)
  ) {
    return false;
  }
  return (
    typeof value.camera.camera_id === "string" &&
    typeof value.camera.connected === "boolean" &&
    typeof value.occupied === "number" &&
    typeof value.vacant === "number" &&
    typeof value.total === "number" &&
    typeof value.inference_ms === "number" &&
    value.slots.every(
      (slot) =>
        isRecord(slot) &&
        typeof slot.slot_id === "string" &&
        (slot.status === "occupied" || slot.status === "vacant"),
    )
  );
}

async function getJson(url: URL): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store" });
  } catch {
    throw new Error("API offline. Check that the backend is running.");
  }
  if (!response.ok) {
    throw new Error(`Backend request failed (${response.status}).`);
  }
  try {
    return await response.json();
  } catch {
    throw new Error("The backend returned an invalid response.");
  }
}

export async function fetchStatus(): Promise<ParkingStatus> {
  const url = new URL("/api/parking/status", apiUrl());
  const result = await getJson(url);
  if (!isParkingStatus(result)) {
    throw new Error("The backend returned an invalid parking status.");
  }
  return result;
}

export async function fetchHistory(limit: number): Promise<ParkingHistory> {
  const url = new URL("/api/parking/history", apiUrl());
  url.searchParams.set("limit", String(limit));
  const result = await getJson(url);
  if (
    !isRecord(result) ||
    typeof result.db_connected !== "boolean" ||
    !Array.isArray(result.events) ||
    !result.events.every(isHistoryEvent)
  ) {
    throw new Error("The backend returned invalid parking history.");
  }
  return {
    db_connected: result.db_connected,
    events: result.events.filter(isHistoryEvent),
  };
}

export async function fetchLayout(): Promise<Layout> {
  const result = await getJson(new URL("/api/parking/layout", apiUrl()));
  if (!isLayout(result)) {
    throw new Error("The backend returned an invalid parking layout.");
  }
  return result;
}

export function getParkingSocketUrl(): string {
  const url = apiUrl();
  url.protocol = "ws:";
  url.pathname = "/api/ws/parking";
  url.search = "";
  url.hash = "";
  return url.toString();
}

export function getLiveKitUrl(): string {
  return localUrl(
    process.env.NEXT_PUBLIC_LIVEKIT_URL,
    "NEXT_PUBLIC_LIVEKIT_URL",
    "ws:",
  ).toString();
}
