import logging
import threading
import time

from app.ai.detector import Detection, VehicleDetector
from app.ingest.rtsp_reader import RTSPReader


logger = logging.getLogger(__name__)


class InferenceWorker:
    def __init__(
        self,
        reader: RTSPReader,
        detector: VehicleDetector,
        every_n_frames: int,
    ) -> None:
        if every_n_frames < 1:
            raise ValueError("every_n_frames must be at least 1")
        self._reader = reader
        self._detector = detector
        self._every_n_frames = every_n_frames
        self._lock = threading.Lock()
        self._detections: list[Detection] = []
        self._inference_ms = 0.0
        self._result_frame_id = 0
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._thread is not None and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(
            target=self._run,
            name="yolo-inference-worker",
            daemon=True,
        )
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread is not None:
            self._thread.join()
            self._thread = None

    def get_latest_result(self) -> tuple[list[Detection], float, int]:
        with self._lock:
            return list(self._detections), self._inference_ms, self._result_frame_id

    def _run(self) -> None:
        last_frame_id = -1
        while not self._stop_event.is_set():
            try:
                frame, _, frame_id = self._reader.get_latest()
                if frame is None or frame_id == last_frame_id:
                    self._stop_event.wait(0.005)
                    continue

                last_frame_id = frame_id
                if frame_id % self._every_n_frames != 0:
                    continue

                detections, inference_ms = self._detector.detect(frame)
                with self._lock:
                    self._detections = detections
                    self._inference_ms = inference_ms
                    self._result_frame_id = frame_id
            except Exception:
                logger.exception("YOLO inference worker failed")
                self._stop_event.wait(0.005)
