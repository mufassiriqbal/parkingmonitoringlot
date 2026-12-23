import logging
import threading
from datetime import datetime, timezone

from bson.codec_options import CodecOptions
from pymongo import ASCENDING, DESCENDING, MongoClient, UpdateOne
from pymongo.database import Database

from app.parking.slots import SlotConfig


logger = logging.getLogger(__name__)


class MongoStore:
    def __init__(self, uri: str, db_name: str) -> None:
        self._uri = uri
        self._db_name = db_name
        self._client: MongoClient | None = None
        self._database: Database | None = None
        self._lock = threading.Lock()
        self._layout_lock = threading.Lock()
        self._connected = False

    @property
    def connected(self) -> bool:
        with self._lock:
            return self._connected

    def connect(self) -> bool:
        client: MongoClient | None = None
        try:
            client = MongoClient(
                self._uri,
                serverSelectionTimeoutMS=2000,
                connectTimeoutMS=2000,
                socketTimeoutMS=2000,
            )
            client.admin.command("ping")
            database = client.get_database(
                self._db_name,
                codec_options=CodecOptions(tz_aware=True),
            )
            with self._lock:
                self._client = client
                self._database = database
                self._connected = True
            return True
        except Exception as error:
            if client is not None:
                try:
                    client.close()
                except Exception as close_error:
                    logger.warning(
                        "MongoDB client cleanup failed (%s)",
                        type(close_error).__name__,
                    )
            with self._lock:
                self._client = None
                self._database = None
                self._connected = False
            logger.error("MongoDB connection failed (%s)", type(error).__name__)
            return False

    def ensure_indexes(self) -> None:
        try:
            database = self._database
            if database is None:
                return
            database.events.create_index(
                [("camera_id", ASCENDING), ("at", DESCENDING)]
            )
            database.slots.create_index(
                [("camera_id", ASCENDING), ("slot_id", ASCENDING)],
                unique=True,
            )
            database.layouts.create_index(
                [("camera_id", ASCENDING), ("version", DESCENDING)],
                unique=True,
            )
            self._set_connected(True)
        except Exception as error:
            self._operation_failed("create indexes", error)

    def upsert_camera(self, camera_id: str, rtsp_url_masked: str) -> None:
        try:
            database = self._database
            if database is None:
                return
            database.cameras.update_one(
                {"camera_id": camera_id},
                {
                    "$set": {
                        "camera_id": camera_id,
                        "rtsp_url_masked": rtsp_url_masked,
                        "updated_at": datetime.now(timezone.utc),
                    }
                },
                upsert=True,
            )
            self._set_connected(True)
        except Exception as error:
            self._operation_failed("upsert camera", error)

    def upsert_slots(self, config: SlotConfig) -> None:
        try:
            database = self._database
            if database is None:
                return
            operations = [
                UpdateOne(
                    {
                        "camera_id": config.camera_id,
                        "slot_id": slot.slot_id,
                    },
                    {
                        "$set": {
                            "camera_id": config.camera_id,
                            "frame_width": config.frame_width,
                            "frame_height": config.frame_height,
                            "slot_id": slot.slot_id,
                            "points": [list(point) for point in slot.points],
                        }
                    },
                    upsert=True,
                )
                for slot in config.slots
            ]
            if operations:
                database.slots.bulk_write(operations, ordered=False)
            self._set_connected(True)
        except Exception as error:
            self._operation_failed("upsert slots", error)

    def insert_events(self, events: list[dict[str, object]]) -> None:
        if not events:
            return
        try:
            database = self._database
            if database is None:
                return
            database.events.insert_many(
                [dict(event) for event in events],
                ordered=False,
            )
            self._set_connected(True)
        except Exception as error:
            self._operation_failed("insert events", error)

    def recent_events(
        self, camera_id: str, limit: int
    ) -> list[dict[str, object]]:
        if limit <= 0:
            return []
        try:
            database = self._database
            if database is None:
                return []
            documents = list(
                database.events.find(
                    {"camera_id": camera_id},
                    {"_id": 0},
                )
                .sort("at", DESCENDING)
                .limit(min(limit, 500))
            )
            self._set_connected(True)
            return documents
        except Exception as error:
            self._operation_failed("read recent events", error)
            return []

    def get_active_layout(self, camera_id: str) -> dict[str, object] | None:
        try:
            database = self._database
            if database is None:
                return None
            document = database.layouts.find_one(
                {"camera_id": camera_id, "active": True},
                {"_id": 0},
                sort=[("version", DESCENDING)],
            )
            self._set_connected(True)
            return document
        except Exception as error:
            self._operation_failed("read active layout", error)
            return None

    def save_layout(
        self,
        camera_id: str,
        layout: dict[str, object],
    ) -> int:
        try:
            database = self._database
            if database is None:
                return 0
            with self._layout_lock:
                latest = database.layouts.find_one(
                    {"camera_id": camera_id},
                    {"version": 1},
                    sort=[("version", DESCENDING)],
                )
                version = int(latest["version"]) + 1 if latest else 1
                document = {
                    "camera_id": camera_id,
                    "version": version,
                    "frame_width": layout["frame_width"],
                    "frame_height": layout["frame_height"],
                    "slots": layout["slots"],
                    "created_at": datetime.now(timezone.utc),
                    "active": True,
                }
                result = database.layouts.insert_one(document)
                database.layouts.update_many(
                    {
                        "camera_id": camera_id,
                        "active": True,
                        "_id": {"$ne": result.inserted_id},
                    },
                    {"$set": {"active": False}},
                )
            self._set_connected(True)
            return version
        except Exception as error:
            self._operation_failed("save layout", error)
            return 0

    def list_layouts(
        self,
        camera_id: str,
        limit: int,
    ) -> list[dict[str, object]]:
        if limit <= 0:
            return []
        try:
            database = self._database
            if database is None:
                return []
            documents = list(
                database.layouts.find(
                    {"camera_id": camera_id},
                    {"_id": 0},
                )
                .sort("version", DESCENDING)
                .limit(min(limit, 100))
            )
            self._set_connected(True)
            return documents
        except Exception as error:
            self._operation_failed("list layouts", error)
            return []

    def close(self) -> None:
        with self._lock:
            client = self._client
            self._client = None
            self._database = None
            self._connected = False
        if client is not None:
            try:
                client.close()
            except Exception as error:
                logger.error("MongoDB close failed (%s)", type(error).__name__)

    def _set_connected(self, connected: bool) -> None:
        with self._lock:
            self._connected = connected

    def _operation_failed(self, operation: str, error: Exception) -> None:
        self._set_connected(False)
        logger.error(
            "MongoDB %s failed (%s)",
            operation,
            type(error).__name__,
        )
