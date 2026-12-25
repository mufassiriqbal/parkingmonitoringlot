"""Read-only Ollama tools backed by the in-process parking service."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from app.services.parking_service import service


def _local_time(value: object) -> str | None:
    if value is None:
        return None

    if isinstance(value, bool):
        raise ValueError("Invalid timestamp")
    if isinstance(value, (int, float)):
        timestamp = datetime.fromtimestamp(value, timezone.utc)
    elif isinstance(value, datetime):
        timestamp = value
        if timestamp.tzinfo is None:
            timestamp = timestamp.replace(tzinfo=timezone.utc)
    elif isinstance(value, str):
        timestamp_text = value[:-1] + "+00:00" if value.endswith("Z") else value
        timestamp = datetime.fromisoformat(timestamp_text)
        if timestamp.tzinfo is None:
            timestamp = timestamp.replace(tzinfo=timezone.utc)
    else:
        raise ValueError("Invalid timestamp")

    return timestamp.astimezone().isoformat()


def get_parking_status() -> dict[str, Any]:
    """Return current totals and camera health."""
    try:
        payload = service.snapshot()
        camera = payload.get("camera")
        if not isinstance(camera, dict):
            return {"error": "Parking data is unavailable"}
        occupied = payload.get("occupied")
        vacant = payload.get("vacant")
        total = payload.get("total")
        return {
            "occupied": occupied,
            "vacant": vacant,
            "total": total,
            "inference_ms": payload.get("inference_ms"),
            "camera_connected": camera.get("connected"),
            "frame_age_ms": camera.get("frame_age_ms"),
            "count": total,
            "summary": f"{vacant} free, {occupied} occupied, {total} total.",
        }
    except Exception:
        return {"error": "Parking data is unavailable"}


def get_slot(slot_id: str) -> dict[str, Any]:
    """Return one slot's status and timing information."""
    try:
        payload = service.snapshot()
        slots = payload.get("slots")
        if not isinstance(slots, list):
            return {"error": "Parking data is unavailable"}
        for slot in slots:
            if isinstance(slot, dict) and slot.get("slot_id") == slot_id:
                return {
                    "slot_id": slot_id,
                    "status": slot.get("status"),
                    "confirmed_since": _local_time(slot.get("confirmed_since")),
                    "last_overlap": slot.get("last_overlap"),
                    "count": 1,
                    "summary": f"Slot {slot_id} is {slot.get('status')}.",
                }
        return {"error": f"Slot '{slot_id}' does not exist"}
    except Exception:
        return {"error": "Parking data is unavailable"}


def list_occupied_slots() -> dict[str, Any]:
    """Return IDs of currently occupied slots."""
    try:
        slots = service.snapshot().get("slots")
        if not isinstance(slots, list):
            return {"error": "Parking data is unavailable"}
        occupied = [
            slot["slot_id"]
            for slot in slots
            if isinstance(slot, dict)
            and slot.get("status") == "occupied"
            and isinstance(slot.get("slot_id"), str)
        ]
        slot_list = ", ".join(occupied) if occupied else "none"
        return {
            "occupied_slots": occupied,
            "count": len(occupied),
            "summary": f"{len(occupied)} slots are occupied: {slot_list}.",
        }
    except Exception:
        return {"error": "Parking data is unavailable"}


def get_history(limit: int = 50) -> dict[str, Any]:
    """Return recent parking changes with times in local time."""
    try:
        events = service.history(max(0, min(limit, 500)))
        history = [
            {
                "slot_id": event.get("slot_id"),
                "old": event.get("old"),
                "new": event.get("new"),
                "time": _local_time(event.get("at")),
            }
            for event in events
        ]
        return {
            "events": history,
            "count": len(history),
            "summary": f"{len(history)} parking changes in recent history.",
        }
    except Exception:
        return {"error": "Parking history is unavailable"}


def get_busiest_hours(days: int = 1) -> dict[str, Any]:
    """Count parking changes by local hour over recent days."""
    try:
        safe_days = max(1, days)
        events = service.history(500)
        now = datetime.now().astimezone()
        cutoff = now - timedelta(days=safe_days)
        counts = [0] * 24
        for event in events:
            local_timestamp = _local_time(event.get("at"))
            if local_timestamp is None:
                continue
            local_event_time = datetime.fromisoformat(local_timestamp)
            if cutoff <= local_event_time <= now:
                counts[local_event_time.hour] += 1
        counts_by_hour = [
            {"hour": hour, "count": count}
            for hour, count in enumerate(counts)
        ]
        top_hours = sorted(
            (
                (entry["hour"], entry["count"])
                for entry in counts_by_hour
                if entry["count"] > 0
            ),
            key=lambda item: (-item[1], item[0]),
        )[:3]
        if top_hours:
            busiest = ", ".join(
                f"{hour:02d}:00 ({count} changes)"
                for hour, count in top_hours
            )
            period = "day" if safe_days == 1 else "days"
            summary = f"Busiest hours over the last {safe_days} {period}: {busiest}."
        else:
            summary = "No parking changes were recorded in the requested period."

        return {
            "days": safe_days,
            "counts_by_hour": counts_by_hour,
            "count": sum(counts),
            "summary": summary,
        }
    except Exception:
        return {"error": "Parking history is unavailable"}


TOOL_SCHEMAS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "get_parking_status",
            "description": "Get current parking totals and camera health.",
            "parameters": {"type": "object", "properties": {}, "required": []},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_slot",
            "description": "Get one slot's status and timing information.",
            "parameters": {
                "type": "object",
                "properties": {"slot_id": {"type": "string"}},
                "required": ["slot_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "list_occupied_slots",
            "description": "List IDs of currently occupied slots.",
            "parameters": {"type": "object", "properties": {}, "required": []},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_history",
            "description": "Get recent parking changes and their local times.",
            "parameters": {
                "type": "object",
                "properties": {
                    "limit": {"type": "integer", "minimum": 0, "maximum": 500}
                },
                "required": [],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_busiest_hours",
            "description": "Count parking changes by local hour over recent days.",
            "parameters": {
                "type": "object",
                "properties": {"days": {"type": "integer", "minimum": 1}},
                "required": [],
            },
        },
    },
]