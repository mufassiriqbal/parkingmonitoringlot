import asyncio
import time

from fastapi import APIRouter, HTTPException, Query, WebSocket, WebSocketDisconnect

from app.services.parking_service import (
    ParkingEvent,
    ParkingLayout,
    ParkingSnapshot,
    service,
)


router = APIRouter()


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
