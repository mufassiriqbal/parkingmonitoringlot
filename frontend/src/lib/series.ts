export interface OccupancyPoint {
  t: number;
  occupied: number;
}

export interface SlotUtilization {
  slot_id: string;
  occupiedMs: number;
}

interface CurrentSlot {
  slot_id: string;
  status: string;
}

interface OccupancyEvent {
  slot_id: string;
  old: string;
  new: string;
  at: string;
}

interface TimedEvent {
  event: OccupancyEvent;
  atMs: number;
  index: number;
}

function orderedEvents(events: OccupancyEvent[], nowMs: number): TimedEvent[] {
  return events
    .map((event, index) => ({ event, index, atMs: Date.parse(event.at) }))
    .filter(({ atMs }) => Number.isFinite(atMs) && atMs <= nowMs)
    .sort((a, b) => b.atMs - a.atMs || b.index - a.index);
}

function undoEvent(
  statuses: Map<string, string>,
  event: OccupancyEvent,
  occupied: number,
): number {
  const currentStatus = statuses.get(event.slot_id);
  if (currentStatus === undefined) return occupied;

  if (currentStatus === "occupied") occupied -= 1;
  if (event.old === "occupied") occupied += 1;
  statuses.set(event.slot_id, event.old);
  return occupied;
}

export function reconstructOccupancy(
  currentSlots: CurrentSlot[],
  events: OccupancyEvent[],
  rangeStartMs: number,
  nowMs: number,
): OccupancyPoint[] {
  const startMs = Math.min(rangeStartMs, nowMs);
  const statuses = new Map(currentSlots.map((slot) => [slot.slot_id, slot.status]));
  const nowOccupied = Array.from(statuses.values()).filter(
    (status) => status === "occupied",
  ).length;
  let occupied = nowOccupied;
  const points: Array<OccupancyPoint & { order: number }> = [
    { t: nowMs, occupied: nowOccupied, order: Number.POSITIVE_INFINITY },
  ];

  for (const [rank, { event, atMs }] of orderedEvents(events, nowMs).entries()) {
    if (!statuses.has(event.slot_id)) continue;
    if (atMs >= startMs) {
      points.push({ t: atMs, occupied, order: -rank });
    }
    occupied = undoEvent(statuses, event, occupied);
  }

  points.push({ t: startMs, occupied, order: Number.NEGATIVE_INFINITY });
  return points
    .sort((a, b) => a.t - b.t || a.order - b.order)
    .map(({ t, occupied: count }) => ({ t, occupied: count }));
}

export function utilizationPerSlot(
  currentSlots: CurrentSlot[],
  events: OccupancyEvent[],
  rangeStartMs: number,
  nowMs: number,
): SlotUtilization[] {
  const startMs = Math.min(rangeStartMs, nowMs);
  const statuses = new Map(currentSlots.map((slot) => [slot.slot_id, slot.status]));
  const occupiedMs = new Map<string, number>(
    Array.from(statuses.keys(), (slotId): [string, number] => [slotId, 0]),
  );
  let cursor = nowMs;

  const addOccupiedInterval = (fromMs: number, toMs: number) => {
    const duration = Math.max(0, toMs - fromMs);
    if (duration === 0) return;
    for (const [slotId, status] of statuses) {
      if (status === "occupied") {
        occupiedMs.set(slotId, (occupiedMs.get(slotId) ?? 0) + duration);
      }
    }
  };

  for (const { event, atMs } of orderedEvents(events, nowMs)) {
    if (!statuses.has(event.slot_id)) continue;
    addOccupiedInterval(Math.max(startMs, atMs), cursor);
    if (atMs <= startMs) {
      cursor = startMs;
      break;
    }
    statuses.set(event.slot_id, event.old);
    cursor = atMs;
  }

  addOccupiedInterval(startMs, cursor);
  return Array.from(occupiedMs, ([slot_id, duration]) => ({
    slot_id,
    occupiedMs: duration,
  }));
}

export function busiestHours(
  events: OccupancyEvent[],
  rangeStartMs: number,
  nowMs: number,
): { hour: number; changes: number }[] {
  const counts = Array.from({ length: 24 }, (_, hour) => ({ hour, changes: 0 }));
  for (const { atMs } of orderedEvents(events, nowMs)) {
    if (atMs < rangeStartMs) continue;
    counts[new Date(atMs).getHours()].changes += 1;
  }
  return counts;
}
