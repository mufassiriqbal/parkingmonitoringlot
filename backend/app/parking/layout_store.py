import json
import logging
from dataclasses import asdict
from pathlib import Path

from app.core.config import get_settings
from app.database.mongo import MongoStore
from app.parking.slots import ParkingSlot, SlotConfig, load_slots


logger = logging.getLogger(__name__)
BACKEND_DIR = Path(__file__).resolve().parents[2]
SLOTS_PATH = BACKEND_DIR.parent / "config" / "parking_slots.json"


def _config_from_document(
    camera_id: str,
    document: dict[str, object],
) -> SlotConfig:
    slots_data = document["slots"]
    if not isinstance(slots_data, list):
        raise ValueError("Layout slots must be a list.")
    slots = [
        ParkingSlot(
            slot_id=str(slot["slot_id"]),
            points=[
                (int(point[0]), int(point[1]))
                for point in slot["points"]
            ],
        )
        for slot in slots_data
        if isinstance(slot, dict)
    ]
    return SlotConfig(
        camera_id=camera_id,
        frame_width=int(document["frame_width"]),
        frame_height=int(document["frame_height"]),
        slots=slots,
    )


def load_layout(camera_id: str) -> SlotConfig | None:
    settings = get_settings()
    mongo_store = MongoStore(settings.MONGO_URI, settings.MONGO_DB)
    try:
        if mongo_store.connect():
            document = mongo_store.get_active_layout(camera_id)
            if document is not None:
                try:
                    return _config_from_document(camera_id, document)
                except (KeyError, TypeError, ValueError, IndexError) as error:
                    logger.warning(
                        "Stored layout is invalid (%s); using JSON fallback",
                        type(error).__name__,
                    )
    except Exception as error:
        logger.warning(
            "Could not load stored layout (%s); using JSON fallback",
            type(error).__name__,
        )
    finally:
        mongo_store.close()

    try:
        config = load_slots(SLOTS_PATH)
    except (OSError, ValueError, KeyError, TypeError) as error:
        logger.error(
            "Could not load parking slot JSON (%s)",
            type(error).__name__,
        )
        return None
    if config is not None and config.camera_id == camera_id:
        return config
    return None


def validate_layout(
    payload: dict[str, object],
    frame_w: int,
    frame_h: int,
) -> list[str]:
    errors: list[str] = []
    if frame_w < 1 or frame_h < 1:
        errors.append("Frame width and height must be positive.")

    slots = payload.get("slots")
    if not isinstance(slots, list):
        return errors + ["Slots must be a list."]
    if len(slots) > 100:
        errors.append("A layout may contain no more than 100 slots.")

    seen_ids: set[str] = set()
    for index, slot in enumerate(slots, start=1):
        if not isinstance(slot, dict):
            errors.append("Slot {} must be an object.".format(index))
            continue
        slot_id = slot.get("slot_id")
        if not isinstance(slot_id, str) or not slot_id.strip():
            errors.append("Slot {} needs a non-empty slot_id.".format(index))
        elif slot_id in seen_ids:
            errors.append("Slot IDs must be unique: {}.".format(slot_id))
        else:
            seen_ids.add(slot_id)

        points = slot.get("points")
        if not isinstance(points, list) or len(points) < 3:
            errors.append(
                "Slot {} must have at least 3 points.".format(index)
            )
            continue
        for point_index, point in enumerate(points, start=1):
            if (
                not isinstance(point, (list, tuple))
                or len(point) != 2
                or not isinstance(point[0], int)
                or not isinstance(point[1], int)
            ):
                errors.append(
                    "Slot {} point {} must contain two integer coordinates."
                    .format(index, point_index)
                )
                continue
            x, y = point
            if not (0 <= x < frame_w and 0 <= y < frame_h):
                errors.append(
                    "Slot {} point {} must be inside the frame."
                    .format(index, point_index)
                )
    return errors


def _local_version() -> int:
    try:
        data = json.loads(SLOTS_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError, TypeError):
        return 0
    version = data.get("version", 0) if isinstance(data, dict) else 0
    return version if isinstance(version, int) and version >= 0 else 0


def save_layout_everywhere(
    camera_id: str,
    config: SlotConfig,
    mongo_store: MongoStore | None = None,
) -> int:
    settings = get_settings()
    store = mongo_store or MongoStore(settings.MONGO_URI, settings.MONGO_DB)
    owns_store = mongo_store is None
    try:
        if not store.connected and store.connect():
            store.ensure_indexes()
        db_version = 0
        if store.connected:
            db_version = store.save_layout(
                camera_id,
                {
                    "frame_width": config.frame_width,
                    "frame_height": config.frame_height,
                    "slots": [
                        {
                            "slot_id": slot.slot_id,
                            "points": [list(point) for point in slot.points],
                        }
                        for slot in config.slots
                    ],
                },
            )
        version = db_version or (_local_version() + 1)
        document = asdict(config)
        document["version"] = version
        SLOTS_PATH.parent.mkdir(parents=True, exist_ok=True)
        SLOTS_PATH.write_text(
            json.dumps(document, indent=2),
            encoding="utf-8",
        )
        return version
    finally:
        if owns_store:
            store.close()
