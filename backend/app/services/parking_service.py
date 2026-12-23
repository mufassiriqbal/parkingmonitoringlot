import logging
import threading
import time
from collections import deque
from datetime import datetime, timezone
from pathlib import Path

from typing_extensions import TypedDict

from app.ai.detector import VehicleDetector
from app.ai.inference_worker import InferenceWorker
from app.core.config import get_settings
from app.core.logging_utils import mask_rtsp
from app.database.mongo import MongoStore
from app.database.writer import EventWriter
from app.ingest.rtsp_reader import RTSPReader
from app.parking.occupancy import OccupancySnapshot, OccupancyTracker
from app.parking.slots import SlotConfig, load_slots


logger = logging.getLogger(__name__)
BACKEND_DIR = Path(__file__).resolve().parents[2]
SLOTS_PATH = BACKEND_DIR.parent / "config" / "parking_slots.json"


class CameraSnapshot(TypedDict):
    camera_id: str
    connected: bool
    frame_id: int
    frame_age_ms: float | None


class SlotSnapshot(TypedDict):
    slot_id: str
    status: str
    confirmed_since: float
    last_overlap: float


class FrameSnapshot(TypedDict):
    width: int
    height: int


class DetectionSnapshot(TypedDict):
    class_name: str
    confidence: float
    x1: int
    y1: int
    x2: int
    y2: int


class LayoutSlotSnapshot(TypedDict):
    slot_id: str
    points: list[list[int]]


class ParkingLayout(TypedDict):
    frame: FrameSnapshot
    slots: list[LayoutSlotSnapshot]


class ParkingSnapshot(TypedDict):
    camera: CameraSnapshot
    frame: FrameSnapshot
    detections: list[DetectionSnapshot]
    inference_ms: float
    occupied: int
    vacant: int
    total: int
    slots: list[SlotSnapshot]


class ParkingEvent(TypedDict):
    slot_id: str
    old: str
    new: str
    at: float


class ParkingService:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._events: deque[ParkingEvent] = deque(maxlen=500)
        self._snapshot: ParkingSnapshot = {
            "camera": {
                "camera_id": "",
                "connected": False,
                "frame_id": 0,
                "frame_age_ms": None,
            },
            "frame": {"width": 0, "height": 0},
            "detections": [],
            "inference_ms": 0.0,
            "occupied": 0,
            "vacant": 0,
            "total": 0,
            "slots": [],
        }
        self._stop_event = threading.Event()
        self._monitor_thread: threading.Thread | None = None
        self._history_thread: threading.Thread | None = None
        self._reader: RTSPReader | None = None
        self._worker: InferenceWorker | None = None
        self._slot_config: SlotConfig | None = None
        self._tracker: OccupancyTracker | None = None
        self._occupancy_snapshot: OccupancySnapshot | None = None
        self._mongo_store: MongoStore | None = None
        self._event_writer: EventWriter | None = None
        self._history_cache: list[dict[str, object]] = []
        self._camera_id = ""

    def start(self) -> None:
        if self._monitor_thread is not None and self._monitor_thread.is_alive():
            return

        self._stop_event.clear()
        settings = get_settings()
        self._camera_id = settings.CAMERA_ID
        with self._lock:
            self._slot_config = None
            self._snapshot = {
                "camera": {
                    "camera_id": self._camera_id,
                    "connected": False,
                    "frame_id": 0,
                    "frame_age_ms": None,
                },
                "frame": {"width": 0, "height": 0},
                "detections": [],
                "inference_ms": 0.0,
                "occupied": 0,
                "vacant": 0,
                "total": 0,
                "slots": [],
            }
            self._history_cache = []

        slot_config = load_slots(SLOTS_PATH)
        with self._lock:
            self._slot_config = slot_config
        if slot_config is None:
            logger.error(
                "Parking slot configuration is missing at %s; "
                "occupancy tracking is disabled",
                SLOTS_PATH,
            )
            self._tracker = None
            self._occupancy_snapshot = None
        else:
            self._tracker = OccupancyTracker(slot_config)
            self._occupancy_snapshot = self._tracker.update([], time.time())

        mongo_store = MongoStore(settings.MONGO_URI, settings.MONGO_DB)
        self._mongo_store = mongo_store
        if mongo_store.connect():
            mongo_store.ensure_indexes()
            mongo_store.upsert_camera(
                settings.CAMERA_ID,
                mask_rtsp(settings.RTSP_URL),
            )
            if slot_config is not None:
                mongo_store.upsert_slots(slot_config)
            if mongo_store.connected:
                self._event_writer = EventWriter(mongo_store)
            else:
                logger.warning(
                    "MongoDB setup failed; continuing with in-memory events"
                )
        else:
            logger.warning(
                "MongoDB is unavailable; continuing with in-memory events"
            )

        logger.info(
            "Starting parking service for camera %s at %s",
            settings.CAMERA_ID,
            mask_rtsp(settings.RTSP_URL),
        )
        reader: RTSPReader | None = None
        worker: InferenceWorker | None = None
        try:
            reader = RTSPReader(settings.RTSP_URL, settings.CAMERA_ID)
            self._reader = reader
            model_path = (BACKEND_DIR / settings.MODEL_PATH).resolve()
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
            self._worker = worker
            reader.start()
            worker.start()
            if self._event_writer is not None:
                self._event_writer.start()

            if self._event_writer is not None:
                history_thread = threading.Thread(
                    target=self._refresh_history,
                    name="mongo-history-reader",
                    daemon=True,
                )
                history_thread.start()
                self._history_thread = history_thread

            monitor_thread = threading.Thread(
                target=self._run,
                name="parking-service",
                daemon=True,
            )
            monitor_thread.start()
            self._monitor_thread = monitor_thread
        except Exception:
            try:
                self.stop()
            except Exception as cleanup_error:
                logger.error(
                    "Parking service startup cleanup failed (%s)",
                    type(cleanup_error).__name__,
                )
            raise

    def stop(self) -> None:
        self._stop_event.set()
        monitor_thread = self._monitor_thread
        history_thread = self._history_thread
        worker = self._worker
        reader = self._reader
        event_writer = self._event_writer
        mongo_store = self._mongo_store
        try:
            if monitor_thread is not None:
                monitor_thread.join()
        finally:
            try:
                if history_thread is not None:
                    history_thread.join()
            finally:
                try:
                    if worker is not None:
                        worker.stop()
                finally:
                    try:
                        if reader is not None:
                            reader.stop()
                    finally:
                        try:
                            if event_writer is not None:
                                event_writer.stop()
                        finally:
                            if mongo_store is not None:
                                mongo_store.close()
                            self._monitor_thread = None
                            self._history_thread = None
                            self._worker = None
                            self._reader = None
                            self._event_writer = None
                            self._mongo_store = None

    @property
    def db_connected(self) -> bool:
        mongo_store = self._mongo_store
        return mongo_store is not None and mongo_store.connected

    def history(self, limit: int = 100) -> list[dict[str, object]]:
        safe_limit = max(0, min(limit, 500))
        with self._lock:
            return [
                dict(event)
                for event in self._history_cache[:safe_limit]
            ]

    def snapshot(self) -> ParkingSnapshot:
        with self._lock:
            snapshot = self._snapshot
            camera = snapshot["camera"]
            return {
                "camera": {
                    "camera_id": camera["camera_id"],
                    "connected": camera["connected"],
                    "frame_id": camera["frame_id"],
                    "frame_age_ms": camera["frame_age_ms"],
                },
                "frame": {
                    "width": snapshot["frame"]["width"],
                    "height": snapshot["frame"]["height"],
                },
                "detections": [
                    {
                        "class_name": detection["class_name"],
                        "confidence": detection["confidence"],
                        "x1": detection["x1"],
                        "y1": detection["y1"],
                        "x2": detection["x2"],
                        "y2": detection["y2"],
                    }
                    for detection in snapshot["detections"]
                ],
                "inference_ms": snapshot["inference_ms"],
                "occupied": snapshot["occupied"],
                "vacant": snapshot["vacant"],
                "total": snapshot["total"],
                "slots": [
                    {
                        "slot_id": slot["slot_id"],
                        "status": slot["status"],
                        "confirmed_since": slot["confirmed_since"],
                        "last_overlap": slot["last_overlap"],
                    }
                    for slot in snapshot["slots"]
                ],
            }

    def layout(self) -> ParkingLayout | None:
        with self._lock:
            slot_config = self._slot_config
        if slot_config is None:
            return None
        return {
            "frame": {
                "width": slot_config.frame_width,
                "height": slot_config.frame_height,
            },
            "slots": [
                {
                    "slot_id": slot.slot_id,
                    "points": [[x, y] for x, y in slot.points],
                }
                for slot in slot_config.slots
            ],
        }

    def events(self, limit: int = 50) -> list[ParkingEvent]:
        safe_limit = max(0, min(limit, 500))
        with self._lock:
            if safe_limit == 0:
                return []
            return [
                {
                    "slot_id": event["slot_id"],
                    "old": event["old"],
                    "new": event["new"],
                    "at": event["at"],
                }
                for event in list(self._events)[-safe_limit:][::-1]
            ]

    def _run(self) -> None:
        while not self._stop_event.is_set():
            try:
                self._update_snapshot()
            except Exception as error:
                logger.error(
                    "Parking service update failed (%s): %s",
                    type(error).__name__,
                    mask_rtsp(str(error)),
                )
            self._stop_event.wait(0.2)

    def _refresh_history(self) -> None:
        while not self._stop_event.is_set():
            mongo_store = self._mongo_store
            if mongo_store is None:
                return
            events = mongo_store.recent_events(self._camera_id, 500)
            with self._lock:
                self._history_cache = events
            self._stop_event.wait(1.0)

    def _update_snapshot(self) -> None:
        reader = self._reader
        worker = self._worker
        if reader is None or worker is None:
            return

        frame, capture_timestamp, frame_id = reader.get_latest()
        connected = reader.is_connected()
        detections, inference_ms, _ = worker.get_latest_result()
        now = time.time()
        frame_height, frame_width = frame.shape[:2] if frame is not None else (0, 0)
        detection_snapshots: list[DetectionSnapshot] = [
            {
                "class_name": detection.class_name,
                "confidence": detection.confidence,
                "x1": detection.x1,
                "y1": detection.y1,
                "x2": detection.x2,
                "y2": detection.y2,
            }
            for detection in detections
        ]

        transitions: list[ParkingEvent] = []
        persisted_transitions: list[dict[str, object]] = []
        if self._tracker is not None:
            self._occupancy_snapshot = self._tracker.update(detections, now)
            for slot_id, old_status, new_status, changed_at in (
                self._tracker.last_transitions()
            ):
                transitions.append(
                    {
                        "slot_id": slot_id,
                        "old": old_status.value,
                        "new": new_status.value,
                        "at": changed_at,
                    }
                )
                persisted_transitions.append(
                    {
                        "camera_id": self._camera_id,
                        "slot_id": slot_id,
                        "old": old_status.value,
                        "new": new_status.value,
                        "at": datetime.fromtimestamp(
                            changed_at, timezone.utc
                        ),
                    }
                )

        occupancy = self._occupancy_snapshot
        slots: list[SlotSnapshot] = []
        occupied = vacant = total = 0
        if occupancy is not None:
            slots = [
                {
                    "slot_id": state.slot_id,
                    "status": state.status.value,
                    "confirmed_since": state.confirmed_since,
                    "last_overlap": state.last_overlap,
                }
                for state in occupancy.slots.values()
            ]
            occupied = occupancy.occupied
            vacant = occupancy.vacant
            total = occupancy.total

        frame_age_ms = (
            max(0.0, (now - capture_timestamp) * 1000)
            if capture_timestamp > 0
            else None
        )
        snapshot: ParkingSnapshot = {
            "camera": {
                "camera_id": self._camera_id,
                "connected": connected,
                "frame_id": frame_id,
                "frame_age_ms": frame_age_ms,
            },
            "frame": {"width": frame_width, "height": frame_height},
            "detections": detection_snapshots,
            "inference_ms": inference_ms,
            "occupied": occupied,
            "vacant": vacant,
            "total": total,
            "slots": slots,
        }
        with self._lock:
            self._snapshot = snapshot
            self._events.extend(transitions)
        event_writer = self._event_writer
        if event_writer is not None and persisted_transitions:
            event_writer.submit(persisted_transitions)


service = ParkingService()
