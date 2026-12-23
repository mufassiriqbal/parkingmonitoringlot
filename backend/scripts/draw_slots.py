import logging
import sys
import time
from pathlib import Path

import numpy as np


BACKEND_DIR = Path(__file__).resolve().parents[1]
PROJECT_ROOT = BACKEND_DIR.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.ingest.rtsp_reader import RTSPReader

import cv2

from app.core.config import get_settings
from app.core.logging_utils import mask_rtsp
from app.parking.slots import ParkingSlot, SlotConfig, load_slots, save_slots


logger = logging.getLogger(__name__)
WINDOW_NAME = "Draw slots"
SLOTS_PATH = PROJECT_ROOT / "config" / "parking_slots.json"


def main() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    settings = get_settings()
    reader = RTSPReader(settings.RTSP_URL, settings.CAMERA_ID)
    logger.info(
        "Starting slot editor for camera %s at %s",
        settings.CAMERA_ID,
        mask_rtsp(settings.RTSP_URL),
    )

    try:
        reader.start()
        frame, _, _ = reader.get_latest()
        while frame is None:
            time.sleep(0.01)
            frame, _, _ = reader.get_latest()

        frame_height, frame_width = frame.shape[:2]
        loaded_config = load_slots(SLOTS_PATH)
        slots = [] if loaded_config is None else loaded_config.slots
        unsaved_changes = False
        status_line = "saved"
        message = ""

        if loaded_config is not None and (
            loaded_config.frame_width != frame_width
            or loaded_config.frame_height != frame_height
        ):
            if loaded_config.frame_width < 1 or loaded_config.frame_height < 1:
                raise ValueError("Slot config frame dimensions must be positive")
            slots = [
                ParkingSlot(
                    slot_id=slot.slot_id,
                    points=[
                        (
                            round(x * frame_width / loaded_config.frame_width),
                            round(y * frame_height / loaded_config.frame_height),
                        )
                        for x, y in slot.points
                    ],
                )
                for slot in slots
            ]
            unsaved_changes = True
            status_line = "unsaved changes"
            message = "Loaded slots scaled to current frame size"

        current_live_frame: np.ndarray | None = frame.copy()
        frozen_frame: np.ndarray | None = None
        current_points: list[tuple[int, int]] = []
        editing_slot_id: str | None = None
        edit_was_frozen = False

        def on_mouse(event: int, x: int, y: int, flags: int, param: object) -> None:
            nonlocal frozen_frame, unsaved_changes, message, status_line
            nonlocal editing_slot_id
            if event == cv2.EVENT_LBUTTONDOWN:
                if current_live_frame is None:
                    return
                if frozen_frame is None:
                    frozen_frame = current_live_frame.copy()
                if 0 <= x < frame_width and 0 <= y < frame_height:
                    current_points.append((x, y))
                    if editing_slot_id is None:
                        unsaved_changes = True
                        status_line = "unsaved changes"
                    message = ""
            elif event == cv2.EVENT_RBUTTONDOWN and current_points:
                if len(current_points) < 3:
                    message = "Polygon needs at least 3 points"
                    return

                if editing_slot_id is not None:
                    for index, slot in enumerate(slots):
                        if slot.slot_id == editing_slot_id:
                            slots[index] = ParkingSlot(
                                slot_id=editing_slot_id,
                                points=list(current_points),
                            )
                            break
                    unsaved_changes = True
                    status_line = "edited {}, unsaved changes".format(
                        editing_slot_id
                    )
                    editing_slot_id = None
                else:
                    used_ids = {slot.slot_id for slot in slots}
                    slot_number = 1
                    while "S{:02d}".format(slot_number) in used_ids:
                        slot_number += 1
                    slots.append(
                        ParkingSlot(
                            slot_id="S{:02d}".format(slot_number),
                            points=list(current_points),
                        )
                    )
                    unsaved_changes = True
                    status_line = "unsaved changes"
                current_points.clear()
                message = ""

        cv2.namedWindow(WINDOW_NAME, cv2.WINDOW_AUTOSIZE)
        cv2.setMouseCallback(WINDOW_NAME, on_mouse)

        while True:
            latest_frame, _, _ = reader.get_latest()
            if frozen_frame is None and latest_frame is not None:
                current_live_frame = latest_frame.copy()

            source_frame = (
                frozen_frame
                if frozen_frame is not None
                else current_live_frame
            )
            if source_frame is None:
                time.sleep(0.01)
                continue
            display = source_frame.copy()

            for slot in slots:
                polygon = np.asarray(slot.points, dtype=np.int32).reshape(
                    (-1, 1, 2)
                )
                color = (
                    (0, 255, 255)
                    if slot.slot_id == editing_slot_id
                    else (0, 255, 0)
                )
                cv2.polylines(display, [polygon], True, color, 2)
                label_x = sum(point[0] for point in slot.points) // len(
                    slot.points
                )
                label_y = sum(point[1] for point in slot.points) // len(
                    slot.points
                )
                cv2.putText(
                    display,
                    slot.slot_id,
                    (label_x, label_y),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.7,
                    color,
                    2,
                )

            if len(current_points) > 1:
                pending_line = np.asarray(
                    current_points, dtype=np.int32
                ).reshape((-1, 1, 2))
                cv2.polylines(
                    display, [pending_line], False, (0, 0, 255), 2
                )
            for point in current_points:
                cv2.circle(display, point, 5, (0, 0, 255), -1)

            if frozen_frame is not None:
                cv2.putText(
                    display,
                    "Frozen",
                    (frame_width - 100, 25),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.7,
                    (0, 0, 255),
                    2,
                )

            status = "unsaved changes" if unsaved_changes else "saved"
            cv2.putText(
                display,
                "Slots: {}  Frame: {}x{}".format(
                    len(slots), frame_width, frame_height
                ),
                (10, 25),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.6,
                (255, 255, 255),
                2,
            )
            cv2.putText(
                display,
                "Status: {}".format(status_line or status),
                (10, 50),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.6,
                (255, 255, 255),
                2,
            )
            if message:
                cv2.putText(
                    display,
                    message,
                    (10, 75),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.55,
                    (0, 165, 255),
                    2,
                )
            if editing_slot_id is not None:
                cv2.putText(
                    display,
                    "EDIT {}".format(editing_slot_id),
                    (10, 100),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.65,
                    (0, 255, 255),
                    2,
                )

            cv2.imshow(WINDOW_NAME, display)
            key = cv2.waitKey(20) & 0xFF

            if key == ord("q"):
                break
            if key == ord("e"):
                if editing_slot_id is not None:
                    message = "Finish or cancel the current edit first"
                elif current_points:
                    message = "Finish or undo the current polygon first"
                else:
                    edit_was_frozen = frozen_frame is not None
                    if not edit_was_frozen and current_live_frame is not None:
                        frozen_frame = current_live_frame.copy()
                    requested_slot_id = input(
                        "Slot ID to redraw (e.g. S05): "
                    ).strip()
                    if not any(
                        slot.slot_id == requested_slot_id for slot in slots
                    ):
                        print("Unknown slot ID")
                        if not edit_was_frozen:
                            frozen_frame = None
                        message = "Unknown slot ID"
                    else:
                        editing_slot_id = requested_slot_id
                        message = ""
            elif key == 27 and editing_slot_id is not None:
                current_points.clear()
                editing_slot_id = None
                if not edit_was_frozen:
                    frozen_frame = None
                message = "Edit cancelled"
            if key == ord("u"):
                if current_points:
                    current_points.pop()
                    if editing_slot_id is None:
                        unsaved_changes = True
                        status_line = "unsaved changes"
                    message = ""
                elif editing_slot_id is not None:
                    message = "Add edit points or press Escape to cancel"
                elif slots:
                    slots.pop()
                    unsaved_changes = True
                    status_line = "unsaved changes"
                    message = "Last slot deleted"
                else:
                    message = "Nothing to undo"
            elif key == ord("r"):
                was_editing = editing_slot_id is not None
                frozen_frame = None
                editing_slot_id = None
                if current_points:
                    if not was_editing:
                        unsaved_changes = True
                        status_line = "unsaved changes"
                    current_points.clear()
                    message = "Unfroze; pending polygon discarded"
                else:
                    message = "Live frame"
            elif key == ord("s"):
                if editing_slot_id is not None:
                    message = "Finish or cancel edit before saving"
                elif current_points and len(current_points) < 3:
                    message = "Cannot save: polygon needs at least 3 points"
                elif current_points:
                    message = "Right-click to close the current polygon first"
                elif any(len(slot.points) < 3 for slot in slots):
                    message = "Cannot save a polygon with fewer than 3 points"
                else:
                    config = SlotConfig(
                        camera_id=settings.CAMERA_ID,
                        frame_width=frame_width,
                        frame_height=frame_height,
                        slots=list(slots),
                    )
                    save_slots(SLOTS_PATH, config)
                    unsaved_changes = False
                    status_line = "saved"
                    message = "Saved to {}".format(SLOTS_PATH)
            elif key == ord("c"):
                answer = input("Clear all slots? Type 'y' to confirm: ")
                if answer.strip().lower() in ("y", "yes"):
                    slots.clear()
                    current_points.clear()
                    editing_slot_id = None
                    unsaved_changes = True
                    status_line = "unsaved changes"
                    message = "All slots cleared"
                else:
                    message = "Clear cancelled"
    finally:
        reader.stop()
        cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
