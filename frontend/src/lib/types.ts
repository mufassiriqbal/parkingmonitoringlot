export type SlotStatus = "occupied" | "vacant";

export interface CameraStatus {
  camera_id: string;
  connected: boolean;
  frame_id: number | string | null;
  frame_age_ms: number | null;
}

export interface FrameSize {
  width: number;
  height: number;
}

export interface Detection {
  class_name: string;
  confidence: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ParkingSlot {
  slot_id: string;
  status: SlotStatus;
  confirmed_since: string | number | null;
  last_overlap: number | string | null;
}

export interface LayoutSlot {
  slot_id: string;
  points: [number, number][];
}

export interface Layout {
  frame: FrameSize;
  slots: LayoutSlot[];
}

export interface LayoutSavePayload {
  frame_width: number;
  frame_height: number;
  slots: LayoutSlot[];
}

export interface LayoutSaveResult {
  version: number;
  slots: number;
  db_saved: boolean;
}

export interface ParkingStatus {
  camera: CameraStatus;
  frame: FrameSize;
  detections: Detection[];
  inference_ms: number;
  occupied: number;
  vacant: number;
  total: number;
  slots: ParkingSlot[];
}

export interface HistoryEvent {
  camera_id: string;
  slot_id: string;
  old: string;
  new: string;
  at: string;
}

export interface ParkingHistory {
  db_connected: boolean;
  events: HistoryEvent[];
}

export interface TransitionMessage {
  type: "transition";
  data?: unknown;
  events?: unknown;
  [key: string]: unknown;
}
