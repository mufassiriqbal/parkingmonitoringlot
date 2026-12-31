import type {
  HistoryEvent,
  Layout,
  LayoutSavePayload,
  LayoutSaveResult,
  ParkingHistory,
  ParkingStatus,
} from "./types";

export function apiBase(): string {
  return (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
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

const MAX_HISTORY_LIMIT = 500;
const LAYOUT_CACHE_KEY = "omnisight_layout_cache_v1";
let layoutCache: Layout | null = null;
const PARKING_LAYOUT_PATH = "/api/parking/layout";

let layoutRequest: Promise<Layout> | null = null;

function readCachedLayout(): Layout | null {
  if (layoutCache) return layoutCache;
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(LAYOUT_CACHE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (isLayout(parsed)) {
      layoutCache = parsed;
      return parsed;
    }
  } catch {}
  return null;
}

function writeCachedLayout(layout: Layout): void {
  layoutCache = layout;
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(LAYOUT_CACHE_KEY, JSON.stringify(layout));
  } catch {}
}

function invalidateLayoutCache(): void {
  layoutCache = null;
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(LAYOUT_CACHE_KEY);
  } catch {}
}

async function getJson(url: string): Promise<unknown> {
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
  const url = `${apiBase()}/api/parking/status`;
  const result = await getJson(url);
  if (!isParkingStatus(result)) {
    throw new Error("The backend returned an invalid parking status.");
  }
  return result;
}

export async function fetchHistory(limit: number): Promise<ParkingHistory> {
  const safeLimit = Number.isFinite(limit)
    ? Math.min(MAX_HISTORY_LIMIT, Math.max(0, Math.floor(limit)))
    : MAX_HISTORY_LIMIT;
  const url = `${apiBase()}/api/parking/history?limit=${encodeURIComponent(String(safeLimit))}`;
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
  const cached = readCachedLayout();
  if (cached) return cached;
  if (layoutRequest) return layoutRequest;
  layoutRequest = getJson(`${apiBase()}${PARKING_LAYOUT_PATH}`)
    .then((result) => {
      if (!isLayout(result)) {
        throw new Error("The backend returned an invalid parking layout.");
      }
      writeCachedLayout(result);
      return result;
    })
    .finally(() => {
      layoutRequest = null;
    });
  return layoutRequest;
}

export function fetchSnapshotUrl(): string {
  return `${apiBase()}/api/parking/snapshot.jpg?_=${Date.now()}`;
}

export class LayoutValidationError extends Error {
  readonly errors: string[];

  constructor(errors: string[]) {
    super(errors.join("\n"));
    this.name = "LayoutValidationError";
    this.errors = errors;
  }
}

export async function saveLayout(
  payload: LayoutSavePayload,
): Promise<LayoutSaveResult> {
  let response: Response;
  try {
    response = await fetch(PARKING_LAYOUT_PATH, {
      method: "PUT",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error("API offline. Check that the backend is running.");
  }

  if (!response.ok) {
    const failure = `Layout save failed (HTTP ${response.status}, PUT ${PARKING_LAYOUT_PATH}).`;
    if (response.status === 422) {
      const result: unknown = await response.json().catch(() => null);
      const details = isRecord(result) ? result.detail ?? result.errors : null;
      const errors = Array.isArray(details)
        ? details.filter((item): item is string => typeof item === "string")
        : [];
      throw new LayoutValidationError([failure, ...errors]);
    }
    if (response.status === 401) {
      throw new Error(`${failure} Sign in to save the layout.`);
    }
    if (response.status === 403) {
      throw new Error(`${failure} Admin access is required to save the layout.`);
    }
    throw new Error(failure);
  }

  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new Error("The backend returned an invalid layout save response.");
  }
  if (
    !isRecord(result) ||
    typeof result.version !== "number" ||
    typeof result.slots !== "number" ||
    typeof result.db_saved !== "boolean"
  ) {
    throw new Error("The backend returned an invalid layout save response.");
  }
  invalidateLayoutCache();
  return {
    version: result.version,
    slots: result.slots,
    db_saved: result.db_saved,
  };
}

export function getParkingSocketUrl(): string {
  const base = apiBase();
  if (!base) {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${protocol}//${window.location.host}/api/ws/parking`;
  }

  const url = new URL(base);
  if (url.protocol === "https:") url.protocol = "wss:";
  else if (url.protocol === "http:") url.protocol = "ws:";
  url.pathname = "/api/ws/parking";
  url.search = "";
  url.hash = "";
  return url.toString();
}

