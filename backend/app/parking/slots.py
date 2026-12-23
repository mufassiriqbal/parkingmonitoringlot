import json
from dataclasses import asdict, dataclass
from pathlib import Path


@dataclass(frozen=True)
class ParkingSlot:
    slot_id: str
    points: list[tuple[int, int]]


@dataclass
class SlotConfig:
    camera_id: str
    frame_width: int
    frame_height: int
    slots: list[ParkingSlot]


def load_slots(path: Path) -> SlotConfig | None:
    if not path.is_file():
        return None

    data = json.loads(path.read_text(encoding="utf-8"))
    slots = [
        ParkingSlot(
            slot_id=str(slot["slot_id"]),
            points=[
                (int(point[0]), int(point[1])) for point in slot["points"]
            ],
        )
        for slot in data["slots"]
    ]
    config = SlotConfig(
        camera_id=str(data["camera_id"]),
        frame_width=int(data["frame_width"]),
        frame_height=int(data["frame_height"]),
        slots=slots,
    )
    if config.frame_width < 1 or config.frame_height < 1:
        raise ValueError("Slot config frame dimensions must be positive")
    return config


def save_slots(path: Path, config: SlotConfig) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(asdict(config), indent=2),
        encoding="utf-8",
    )
