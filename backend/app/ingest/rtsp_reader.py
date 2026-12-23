import os

os.environ["OPENCV_FFMPEG_CAPTURE_OPTIONS"] = "rtsp_transport;tcp"

import logging
import threading
import time

import cv2
import numpy as np

from app.core.logging_utils import mask_rtsp


logger = logging.getLogger(__name__)


class RTSPReader:
    def __init__(self, url: str, camera_id: str) -> None:
        self._url = url
        self._camera_id = camera_id
        self._lock = threading.Lock()
        self._capture_lock = threading.Lock()
        self._latest_frame: np.ndarray | None = None
        self._capture_timestamp = 0.0
        self._frame_id = 0
        self._connected = False
        self._capture: cv2.VideoCapture | None = None
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._thread is not None and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(
            target=self._read_frames,
            name="rtsp-reader-{}".format(self._camera_id),
            daemon=True,
        )
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        with self._capture_lock:
            capture = self._capture
            self._capture = None
        if capture is not None:
            capture.release()

        if self._thread is not None:
            self._thread.join()
            self._thread = None

        with self._lock:
            self._connected = False

    def get_latest(self) -> tuple[np.ndarray | None, float, int]:
        with self._lock:
            return self._latest_frame, self._capture_timestamp, self._frame_id

    def is_connected(self) -> bool:
        with self._lock:
            return self._connected

    def _set_capture(self, capture: cv2.VideoCapture | None) -> None:
        with self._capture_lock:
            self._capture = capture

    def _set_connected(self, connected: bool) -> None:
        with self._lock:
            was_connected = self._connected
            self._connected = connected

        if was_connected and not connected:
            logger.warning(
                "Camera %s disconnected from %s",
                self._camera_id,
                mask_rtsp(self._url),
            )

    def _read_frames(self) -> None:
        backoff = 1.0
        attempt = 0

        while not self._stop_event.is_set():
            capture: cv2.VideoCapture | None = None
            try:
                attempt += 1
                logger.info(
                    "Reconnect attempt %d for camera %s at %s",
                    attempt,
                    self._camera_id,
                    mask_rtsp(self._url),
                )
                capture = cv2.VideoCapture(
                    self._url,
                    cv2.CAP_FFMPEG,
                    [
                        cv2.CAP_PROP_OPEN_TIMEOUT_MSEC,
                        5000,
                        cv2.CAP_PROP_READ_TIMEOUT_MSEC,
                        5000,
                    ],
                )
                if self._stop_event.is_set():
                    capture.release()
                    break

                self._set_capture(capture)
                if not capture.isOpened():
                    raise RuntimeError("RTSP stream could not be opened")

                capture.set(cv2.CAP_PROP_BUFFERSIZE, 1)
                self._set_connected(True)
                logger.info(
                    "Camera %s connected to %s",
                    self._camera_id,
                    mask_rtsp(self._url),
                )

                while not self._stop_event.is_set():
                    success, frame = capture.read()
                    if not success or frame is None:
                        raise RuntimeError("RTSP frame read failed")

                    with self._lock:
                        self._latest_frame = frame
                        self._capture_timestamp = time.time()
                        self._frame_id += 1
                    backoff = 1.0
                    attempt = 0

                self._set_connected(False)
                self._set_capture(None)
                capture.release()
            except Exception as error:
                self._set_connected(False)
                self._set_capture(None)
                if capture is not None:
                    try:
                        capture.release()
                    except Exception as release_error:
                        logger.warning(
                            "Camera %s capture release failed for %s (%s)",
                            self._camera_id,
                            mask_rtsp(self._url),
                            type(release_error).__name__,
                        )

                if self._stop_event.is_set():
                    break
                logger.warning(
                    "Camera %s connection/read failed for %s (%s); "
                    "retrying in %.0f seconds",
                    self._camera_id,
                    mask_rtsp(self._url),
                    type(error).__name__,
                    backoff,
                )
                if self._stop_event.wait(backoff):
                    break
                backoff = min(backoff * 2, 10.0)

        self._set_connected(False)
        self._set_capture(None)

