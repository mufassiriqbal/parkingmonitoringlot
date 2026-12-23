from dataclasses import dataclass
from enum import Enum

import cv2
import numpy as np

from app.ai.detector import Detection
from app.parking.slots import SlotConfig


class SlotStatus(str, Enum):
    OCCUPIED = "occupied"
    VACANT = "vacant"


@dataclass
class SlotState:
    slot_id: str
    status: SlotStatus
    confirmed_since: float
    occupied_votes: int
    vacant_votes: int
    last_overlap: float = 0.0


@dataclass(frozen=True)
class OccupancySnapshot:
    slots: dict[str, SlotState]
    occupied: int
    vacant: int
    total: int


class OccupancyTracker:
    def __init__(
        self,
        config: SlotConfig,
        occupy_frames: int = 5,
        vacate_frames: int = 8,
        vacate_frames_no_free: int = 30,
    ) -> None:
        if (
            occupy_frames < 1
            or vacate_frames < 1
            or vacate_frames_no_free < 1
        ):
            raise ValueError("Frame thresholds must be at least 1")
        self._config = config
        self._occupy_frames = occupy_frames
        self._vacate_frames = vacate_frames
        self._vacate_frames_no_free = vacate_frames_no_free
        self._initialized = False
        self._states = {
            slot.slot_id: SlotState(
                slot_id=slot.slot_id,
                status=SlotStatus.VACANT,
                confirmed_since=0.0,
                occupied_votes=0,
                vacant_votes=0,
            )
            for slot in config.slots
        }
        self._last_transitions: list[
            tuple[str, SlotStatus, SlotStatus, float]
        ] = []

    def last_transitions(
        self,
    ) -> list[tuple[str, SlotStatus, SlotStatus, float]]:
        return list(self._last_transitions)

    def update(
        self, detections: list[Detection], now: float
    ) -> OccupancySnapshot:
        self._last_transitions = []
        for slot in self._config.slots:
            state = self._states[slot.slot_id]
            if not self._initialized:
                state.confirmed_since = now

            points = np.asarray(slot.points, dtype=np.int32)
            min_x, min_y = points.min(axis=0)
            max_x, max_y = points.max(axis=0)
            polygon = (points - (min_x, min_y)).reshape((-1, 1, 2))
            mask = np.zeros(
                (int(max_y - min_y + 1), int(max_x - min_x + 1)),
                dtype=np.uint8,
            )
            cv2.fillPoly(mask, [polygon], 1)
            slot_area = int(np.count_nonzero(mask))
            best_overlap = 0.0
            if slot_area:
                for detection in detections:
                    if detection.class_name.lower() not in ("car", "bike"):
                        continue
                    left = max(detection.x1, int(min_x))
                    top = max(detection.y1, int(min_y))
                    right = min(detection.x2, int(max_x))
                    bottom = min(detection.y2, int(max_y))
                    if left > right or top > bottom:
                        continue
                    covered = mask[
                        top - int(min_y) : bottom - int(min_y) + 1,
                        left - int(min_x) : right - int(min_x) + 1,
                    ]
                    best_overlap = max(
                        best_overlap,
                        int(np.count_nonzero(covered)) / slot_area,
                    )

            state.last_overlap = best_overlap
            vehicle_on_slot = best_overlap >= 0.25

            if vehicle_on_slot:
                state.occupied_votes += 1
                state.vacant_votes = 0
                if (
                    state.status != SlotStatus.OCCUPIED
                    and state.occupied_votes >= self._occupy_frames
                ):
                    old_status = state.status
                    state.status = SlotStatus.OCCUPIED
                    state.confirmed_since = now
                    self._last_transitions.append(
                        (slot.slot_id, old_status, state.status, now)
                    )
                continue

            center = np.mean(np.asarray(slot.points, dtype=np.float32), axis=0)
            free_box_on_slot = any(
                detection.class_name.lower() == "free"
                and detection.x1 <= center[0] <= detection.x2
                and detection.y1 <= center[1] <= detection.y2
                for detection in detections
            )
            vacate_threshold = (
                self._vacate_frames
                if free_box_on_slot
                else self._vacate_frames_no_free
            )
            state.vacant_votes += 1
            state.occupied_votes = 0
            if (
                state.status != SlotStatus.VACANT
                and state.vacant_votes >= vacate_threshold
            ):
                old_status = state.status
                state.status = SlotStatus.VACANT
                state.confirmed_since = now
                self._last_transitions.append(
                    (slot.slot_id, old_status, state.status, now)
                )

        self._initialized = True
        snapshot_slots = {
            slot_id: SlotState(
                slot_id=state.slot_id,
                status=state.status,
                confirmed_since=state.confirmed_since,
                occupied_votes=state.occupied_votes,
                vacant_votes=state.vacant_votes,
                last_overlap=state.last_overlap,
            )
            for slot_id, state in self._states.items()
        }
        occupied = sum(
            state.status == SlotStatus.OCCUPIED
            for state in snapshot_slots.values()
        )
        vacant = sum(
            state.status == SlotStatus.VACANT
            for state in snapshot_slots.values()
        )
        return OccupancySnapshot(
            slots=snapshot_slots,
            occupied=occupied,
            vacant=vacant,
            total=len(snapshot_slots),
        )
