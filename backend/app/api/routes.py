import asyncio
import secrets
import time

import cv2
from fastapi import (
    APIRouter,
    Depends,
    Header,
    HTTPException,
    Query,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.responses import Response
from pydantic import BaseModel

from app.api.auth_guard import require_admin
from app.core.config import get_settings
from app.core.security import verify_api_auth
from app.database.mongo import MongoStore
from app.parking.layout_store import save_layout_everywhere, validate_layout
from app.parking.slots import ParkingSlot, SlotConfig
from app.services.parking_service import (
    ParkingEvent,
    ParkingLayout,
    ParkingSnapshot,
    service,
)


router = APIRouter()


class LayoutSlotRequest(BaseModel):
    slot_id: str
    points: list[list[int]]


class LayoutRequest(BaseModel):
    frame_width: int
    frame_height: int
    slots: list[LayoutSlotRequest]


def _event_key(event: ParkingEvent) -> tuple[str, str, str, float]:
    return event["slot_id"], event["old"], event["new"], event["at"]


@router.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/api/cameras")
async def cameras() -> list[dict[str, object]]:
    camera = service.snapshot()["camera"]
    return [
        {
            "camera_id": camera["camera_id"],
            "connected": camera["connected"],
            "frame_age_ms": camera["frame_age_ms"],
        }
    ]


@router.get("/api/parking/status")
async def parking_status() -> ParkingSnapshot:
    return service.snapshot()


@router.get("/api/parking/layout")
async def parking_layout() -> ParkingLayout:
    layout = service.layout()
    if layout is None:
        raise HTTPException(
            status_code=503,
            detail="Parking slot layout is not loaded.",
        )
    return layout


@router.get("/api/parking/snapshot.jpg")
async def parking_snapshot_image() -> Response:
    frame = service.latest_frame()
    if frame is None:
        raise HTTPException(
            status_code=503,
            detail="No camera frame is available yet.",
        )
    success, encoded = cv2.imencode(
        ".jpg",
        frame,
        [cv2.IMWRITE_JPEG_QUALITY, 85],
    )
    if not success:
        raise HTTPException(
            status_code=503,
            detail="The latest camera frame could not be encoded.",
        )
    return Response(content=encoded.tobytes(), media_type="image/jpeg")


@router.put("/api/parking/layout")
async def save_parking_layout(
    payload: LayoutRequest,
    _admin: None = Depends(require_admin),
    x_admin_token: str | None = Header(default=None, alias="X-Admin-Token"),
) -> dict[str, int | bool]:
    settings = get_settings()
    if not x_admin_token or not secrets.compare_digest(
        x_admin_token,
        settings.ADMIN_TOKEN,
    ):
        raise HTTPException(status_code=403, detail="Invalid admin token.")

    slots_payload = [
        {"slot_id": slot.slot_id, "points": slot.points}
        for slot in payload.slots
    ]
    errors = validate_layout(
        {"slots": slots_payload},
        payload.frame_width,
        payload.frame_height,
    )
    if errors:
        raise HTTPException(status_code=422, detail=errors)

    config = SlotConfig(
        camera_id=settings.CAMERA_ID,
        frame_width=payload.frame_width,
        frame_height=payload.frame_height,
        slots=[
            ParkingSlot(
                slot_id=slot.slot_id,
                points=[(point[0], point[1]) for point in slot.points],
            )
            for slot in payload.slots
        ],
    )
    mongo_store = service.mongo_store
    owns_store = mongo_store is None
    if mongo_store is None:
        mongo_store = MongoStore(settings.MONGO_URI, settings.MONGO_DB)
    try:
        version = save_layout_everywhere(
            settings.CAMERA_ID,
            config,
            mongo_store,
        )
        db_saved = mongo_store.connected
    finally:
        if owns_store:
            mongo_store.close()
    service.apply_layout(config)
    return {
        "version": version,
        "slots": len(config.slots),
        "db_saved": db_saved,
    }


@router.get("/api/parking/layout/history")
async def parking_layout_history(
    limit: int = Query(default=20, ge=1, le=100),
) -> list[dict[str, object]]:
    mongo_store = service.mongo_store
    if mongo_store is None:
        return []
    return mongo_store.list_layouts(get_settings().CAMERA_ID, limit)


@router.get("/api/parking/events")
async def parking_events(
    limit: int = Query(default=50, ge=0, le=500),
) -> list[ParkingEvent]:
    return service.events(limit)


@router.get("/api/parking/history")
async def parking_history(
    limit: int = Query(default=100, ge=0, le=500),
) -> dict[str, object]:
    connected = service.db_connected
    return {
        "db_connected": connected,
        "events": service.history(limit) if connected else [],
    }


@router.websocket("/api/ws/parking")
async def parking_websocket(websocket: WebSocket) -> None:
    if not verify_api_auth(websocket):
        await websocket.close(code=4401, reason="Unauthorized")
        return
    try:
        await websocket.accept()
        known_events = {
            _event_key(event) for event in service.events(500)
        }
        next_snapshot_at = time.monotonic()
        while True:
            current_events = service.events(500)
            current_keys = {_event_key(event) for event in current_events}
            for event in reversed(current_events):
                if _event_key(event) not in known_events:
                    await websocket.send_json(
                        {"type": "transition", **event}
                    )
            known_events = current_keys

            now = time.monotonic()
            if now >= next_snapshot_at:
                await websocket.send_json(service.snapshot())
                next_snapshot_at = now + 1.0
            await asyncio.sleep(0.1)
    except WebSocketDisconnect:
        return
