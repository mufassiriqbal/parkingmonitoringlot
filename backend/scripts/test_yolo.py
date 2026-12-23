import logging
import sys
import time
from pathlib import Path

import numpy as np


BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from app.ingest.rtsp_reader import RTSPReader

import cv2

from app.ai.detector import VehicleDetector, draw_detections
from app.ai.inference_worker import InferenceWorker

from app.core.config import get_settings
from app.core.logging_utils import mask_rtsp


logger = logging.getLogger(__name__)


def main() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    exit_reason = "exception: main loop terminated unexpectedly"
    reader: RTSPReader | None = None
    worker: InferenceWorker | None = None

    try:
        settings = get_settings()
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

        previous_display_time = time.monotonic()
        last_alive_log = previous_display_time
        display_fps = 0.0
        reader.start()
        worker.start()

        while True:
            now = time.monotonic()
            elapsed = now - previous_display_time
            if elapsed > 0:
                display_fps = 1.0 / elapsed
            previous_display_time = now

            frame, capture_timestamp, frame_id = reader.get_latest()
            frame_age = time.time() - capture_timestamp
            detections, inference_ms, _ = worker.get_latest_result()

            if frame is None:
                display = np.zeros((240, 640, 3), dtype=np.uint8)
                cv2.putText(
                    display,
                    "Waiting for camera...",
                    (10, 30),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.6,
                    (0, 255, 0),
                    2,
                )
            else:
                display = draw_detections(frame, detections)

            if frame_age > 2.0:
                cv2.putText(
                    display,
                    "CAMERA OFFLINE - reconnecting",
                    (10, 68),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.7,
                    (0, 0, 255),
                    2,
                )

            class_counts = {"car": 0, "bike": 0, "free": 0}
            for detection in detections:
                name = detection.class_name.lower()
                if name in class_counts:
                    class_counts[name] += 1

            cv2.putText(
                display,
                "FPS: {:.1f}  Inference: {:.1f} ms".format(
                    display_fps, inference_ms
                ),
                (10, 22),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.5,
                (255, 255, 255),
                1,
            )
            cv2.putText(
                display,
                "Detections: {}  car: {}  bike: {}  free: {}".format(
                    len(detections),
                    class_counts["car"],
                    class_counts["bike"],
                    class_counts["free"],
                ),
                (10, 42),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.5,
                (255, 255, 255),
                1,
            )
            cv2.imshow("YOLO test", display)

            key = cv2.waitKey(1) & 0xFF
            if key == ord("q"):
                exit_reason = "q pressed"
                break
            if cv2.getWindowProperty(
                "YOLO test", cv2.WND_PROP_VISIBLE
            ) < 1:
                exit_reason = "window closed"
                break

            now = time.monotonic()
            if now - last_alive_log >= 10:
                logger.info(
                    "alive: frames=%d inference_ms=%.1f",
                    frame_id,
                    inference_ms,
                )
                last_alive_log = now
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


if __name__ == "__main__":
    main()
