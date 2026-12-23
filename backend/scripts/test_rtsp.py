import logging
import sys
import time
from pathlib import Path

import numpy as np


BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from app.ingest.rtsp_reader import RTSPReader

import cv2

from app.core.config import get_settings


def main() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    settings = get_settings()
    reader = RTSPReader(settings.RTSP_URL, settings.CAMERA_ID)
    reader.start()

    previous_frame_id = 0
    previous_frame_time = time.monotonic()
    display_fps = 0.0

    try:
        while True:
            frame, capture_timestamp, frame_id = reader.get_latest()
            display = None if frame is None else frame.copy()

            if display is not None:
                now = time.time()
                frame_age_ms = (now - capture_timestamp) * 1000
                if frame_id != previous_frame_id:
                    monotonic_now = time.monotonic()
                    elapsed = monotonic_now - previous_frame_time
                    if elapsed > 0:
                        display_fps = 1.0 / elapsed
                    previous_frame_time = monotonic_now
                    previous_frame_id = frame_id

                cv2.putText(
                    display,
                    "frame_id: {}  FPS: {:.1f}  age: {:.0f} ms".format(
                        frame_id, display_fps, frame_age_ms
                    ),
                    (10, 30),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.7,
                    (0, 255, 0),
                    2,
                )
                cv2.imshow("RTSP test", display)
            else:
                display = np.zeros((240, 640, 3), dtype=np.uint8)
                cv2.putText(
                    display,
                    "Waiting for camera...",
                    (10, 30),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.7,
                    (0, 255, 0),
                    2,
                )
                cv2.imshow("RTSP test", display)

            if cv2.waitKey(1) & 0xFF == ord("q"):
                break
    finally:
        reader.stop()
        cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
