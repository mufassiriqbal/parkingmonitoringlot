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

from app.ai.detector import VehicleDetector
from app.ai.inference_worker import InferenceWorker

from app.core.config import get_settings
from app.core.logging_utils import mask_rtsp
from app.parking.occupancy import OccupancyTracker, SlotStatus
from app.parking.slots import load_slots


logger = logging.getLogger(__name__)
SLOTS_PATH = PROJECT_ROOT / "config" / "parking_slots.json"
DISCONNECT_TIMEOUT_SECONDS = 15.0
DEBUG = True


def main() -> int:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    exit_reason = "exception: occupancy monitor exited unexpectedly"
    reader: RTSPReader | None = None
    worker: InferenceWorker | None = None
    try:
        settings = get_settings()
        slot_config = load_slots(SLOTS_PATH)
        if slot_config is None:
            exit_reason = "exception: parking slots file is missing"
            print(
                "ERROR: Parking slots file not found: {}. Run draw_slots.py first.".format(
                    SLOTS_PATH
                ),
                file=sys.stderr,
            )
            return 1

        logger.info(
            "Starting occupancy test for camera %s at %s",
            settings.CAMERA_ID,
            mask_rtsp(settings.RTSP_URL),
        )
        model_path = (BACKEND_DIR / settings.MODEL_PATH).resolve()
        reader = RTSPReader(settings.RTSP_URL, settings.CAMERA_ID)
        detector = VehicleDetector(
            model_path=model_path,
            device=str(settings.DEVICE),
            conf=settings.CONF_THRESHOLD,
            imgsz=settings.IMG_SIZE,
        )
        worker = InferenceWorker(
            reader=reader,
            detector=detector,
            every_n_frames=settings.INFERENCE_EVERY_N_FRAMES,
        )
        tracker = OccupancyTracker(slot_config)
        snapshot = tracker.update([], time.time())

        reader.start()
        worker.start()

        last_inference_frame_id = 0
        last_report_time = time.monotonic()
        disconnected_since: float | None = None
        frame_size_warning_printed = False

        while True:
            loop_start = time.monotonic()
            frame, _, frame_id = reader.get_latest()
            detections, inference_ms, inference_frame_id = (
                worker.get_latest_result()
            )
            if (
                inference_frame_id > 0
                and inference_frame_id != last_inference_frame_id
            ):
                snapshot = tracker.update(detections, time.time())
                last_inference_frame_id = inference_frame_id
                for slot_id, old_status, new_status, changed_at in (
                    tracker.last_transitions()
                ):
                    print(
                        "CHANGE {} {} -> {} at {}".format(
                            slot_id,
                            old_status.value,
                            new_status.value,
                            time.strftime(
                                "%H:%M:%S", time.localtime(changed_at)
                            ),
                        ),
                        flush=True,
                    )

            connected = reader.is_connected()
            now = time.monotonic()
            if connected:
                disconnected_since = None
            elif disconnected_since is None:
                disconnected_since = now
            camera_timeout = (
                disconnected_since is not None
                and now - disconnected_since >= DISCONNECT_TIMEOUT_SECONDS
            )

            if frame is not None:
                frame_height, frame_width = frame.shape[:2]
                if (
                    not frame_size_warning_printed
                    and (
                        frame_width != slot_config.frame_width
                        or frame_height != slot_config.frame_height
                    )
                ):
                    print(
                        "WARNING: Live frame is {}x{} but slots were drawn at "
                        "{}x{}; the slots need to be redrawn.".format(
                            frame_width,
                            frame_height,
                            slot_config.frame_width,
                            slot_config.frame_height,
                        ),
                        flush=True,
                    )
                    frame_size_warning_printed = True
                display = frame.copy()
                for detection in detections:
                    class_name = detection.class_name.lower()
                    color = {
                        "car": (0, 255, 0),
                        "bike": (0, 165, 255),
                        "free": (128, 128, 128),
                    }.get(class_name, (128, 128, 128))
                    cv2.rectangle(
                        display,
                        (detection.x1, detection.y1),
                        (detection.x2, detection.y2),
                        color,
                        2,
                    )
                    cv2.putText(
                        display,
                        "{} {:.0f}%".format(
                            class_name, detection.confidence * 100
                        ),
                        (detection.x1, max(15, detection.y1 - 5)),
                        cv2.FONT_HERSHEY_SIMPLEX,
                        0.45,
                        color,
                        1,
                    )

            else:
                display = np.zeros(
                    (
                        max(1, slot_config.frame_height),
                        max(1, slot_config.frame_width),
                        3,
                    ),
                    dtype=np.uint8,
                )

            for slot in slot_config.slots:
                state = snapshot.slots[slot.slot_id]
                color = (
                    (0, 0, 255)
                    if state.status == SlotStatus.OCCUPIED
                    else (0, 255, 0)
                )
                polygon = np.asarray(
                    slot.points, dtype=np.int32
                ).reshape((-1, 1, 2))
                cv2.polylines(display, [polygon], True, color, 2)
                center_x = sum(point[0] for point in slot.points) // len(
                    slot.points
                )
                center_y = sum(point[1] for point in slot.points) // len(
                    slot.points
                )
                cv2.putText(
                    display,
                    "{} {} {:.2f}".format(
                        slot.slot_id,
                        "occ"
                        if state.status == SlotStatus.OCCUPIED
                        else "vac",
                        state.last_overlap,
                    ),
                    (center_x, center_y),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.55,
                    color,
                    2,
                )

            cv2.putText(
                display,
                "Occupied: {}  Vacant: {}  Total: {}".format(
                    snapshot.occupied,
                    snapshot.vacant,
                    snapshot.total,
                ),
                (10, 25),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.65,
                (255, 255, 255),
                2,
            )
            cv2.putText(
                display,
                "Inference: {:.1f} ms".format(inference_ms),
                (10, 50),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.55,
                (255, 255, 255),
                1,
            )
            cv2.imshow("Occupancy test", display)

            if now - last_report_time >= 10:
                for state in snapshot.slots.values():
                    since = time.strftime(
                        "%H:%M:%S", time.localtime(state.confirmed_since)
                    )
                    print(
                        "{} {} since {}".format(
                            state.slot_id, state.status.value, since
                        )
                    )
                print(
                    "Totals: occupied={} vacant={} total={}".format(
                        snapshot.occupied,
                        snapshot.vacant,
                        snapshot.total,
                    )
                )
                if DEBUG:
                    for state in snapshot.slots.values():
                        if 0.10 <= state.last_overlap < 0.25:
                            print(
                                "DEBUG near-miss {} overlap={:.2f}".format(
                                    state.slot_id, state.last_overlap
                                ),
                                flush=True,
                            )
                logger.info(
                    "alive: frames=%d connected=%s camera=%s url=%s",
                    frame_id,
                    connected,
                    settings.CAMERA_ID,
                    mask_rtsp(settings.RTSP_URL),
                )
                last_report_time = now

            if cv2.waitKey(1) & 0xFF == ord("q"):
                exit_reason = "q pressed"
                break
            if camera_timeout:
                exit_reason = "camera disconnected and not recovered"
                break

            elapsed = time.monotonic() - loop_start
            time.sleep(max(0.0, 0.2 - elapsed))
    except Exception as error:
        exit_reason = "exception: {}".format(mask_rtsp(str(error)))
        logger.error("%s", exit_reason)
        raise
    finally:
        logger.info("Exit reason: %s", exit_reason)
        if worker is not None:
            worker.stop()
        if reader is not None:
            reader.stop()
        cv2.destroyAllWindows()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
