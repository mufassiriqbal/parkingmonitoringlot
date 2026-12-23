import sys
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

from app.ai.detector import Detection
from app.parking.occupancy import OccupancyTracker
from app.parking.slots import load_slots

cfg = load_slots(ROOT / "config" / "parking_slots.json")
if cfg is None:
    raise SystemExit("config/parking_slots.json not found")

slot = next(s for s in cfg.slots if s.slot_id == "S04")
pts = np.array(slot.points, dtype=np.int32)
x, y, w, h = cv2.boundingRect(pts)
cx, cy = int(pts[:, 0].mean()), int(pts[:, 1].mean())

car = Detection("car", 0.9, x, y, x + w, y + h)
free = Detection("free", 0.9, cx - 20, cy - 20, cx + 20, cy + 20)

t = 0.0


def run(
    tracker: OccupancyTracker,
    detections: list[Detection],
    frames: int,
) -> list[str]:
    global t
    statuses: list[str] = []
    for _ in range(frames):
        snapshot = tracker.update(detections, t)
        t += 0.2
        statuses.append(snapshot.slots["S04"].status.value)
    return statuses


def report(number: int, scenario: str, actual: str, expected: str) -> bool:
    passed = actual == expected
    print(
        "{}. {}: {} (expected {}, got {})".format(
            number, scenario, "PASS" if passed else "FAIL", expected, actual
        )
    )
    return passed


tracker = OccupancyTracker(cfg)
results = [
    report(
        1,
        "car present (12 frames)",
        run(tracker, [car], 12)[-1],
        "occupied",
    ),
    report(
        2,
        "car gone, no free box (40 frames)",
        run(tracker, [], 40)[-1],
        "vacant",
    ),
    report(
        3,
        "car present again (12 frames)",
        run(tracker, [car], 12)[-1],
        "occupied",
    ),
    report(
        4,
        "car gone, free box present (12 frames)",
        run(tracker, [free], 12)[-1],
        "vacant",
    ),
]

dropout_tracker = OccupancyTracker(cfg)
run(dropout_tracker, [car], 12)
dropout_statuses = run(dropout_tracker, [], 5)
return_statuses = run(dropout_tracker, [car], 12)
short_dropout_actual = (
    "occupied throughout"
    if all(
        status == "occupied"
        for status in dropout_statuses + return_statuses
    )
    else "not occupied throughout"
)
results.append(
    report(
        5,
        "short dropout (5 missing, then 12 present)",
        short_dropout_actual,
        "occupied throughout",
    )
)

if not all(results):
    raise SystemExit(1)