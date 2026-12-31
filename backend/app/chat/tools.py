"""Read-only Ollama tools backed by the local parking HTTP API."""

from __future__ import annotations

import inspect
import os
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, get_type_hints

import httpx


REQUEST_TIMEOUT_SECONDS = 5.0
MAX_HISTORY = 500


def _api_url() -> str:
    return os.environ.get("PARKING_API_URL", "http://127.0.0.1:8000").rstrip("/")


def _get_json(
    path: str,
    params: dict[str, int] | None = None,
) -> tuple[dict[str, Any] | None, dict[str, str] | None]:
    try:
        response = httpx.get(
            f"{_api_url()}{path}",
            params=params,
            timeout=REQUEST_TIMEOUT_SECONDS,
        )
        response.raise_for_status()
        payload: Any = response.json()
    except httpx.TimeoutException:
        return None, {"error": "Parking API timed out"}
    except httpx.HTTPStatusError:
        return None, {"error": "Parking API request failed"}
    except httpx.RequestError:
        return None, {"error": "Parking API is unavailable"}
    except ValueError:
        return None, {"error": "Parking API returned invalid data"}

    if not isinstance(payload, dict):
        return None, {"error": "Parking API returned invalid data"}
    return payload, None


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


def _history_events(
    limit: int,
) -> tuple[list[dict[str, Any]] | None, dict[str, str] | None]:
    safe_limit = max(0, min(limit, MAX_HISTORY))
    payload, error = _get_json("/api/parking/history", {"limit": safe_limit})
    if error is not None:
        return None, error
    events = payload.get("events") if payload is not None else None
    if not isinstance(events, list) or not all(isinstance(item, dict) for item in events):
        return None, {"error": "Parking API returned invalid history"}
    return events, None


def get_parking_status() -> dict[str, Any]:
    """Get current parking totals and camera health."""
    try:
        payload, error = _get_json("/api/parking/status")
        if error is not None:
            return error
        camera = payload.get("camera") if payload is not None else None
        if not isinstance(camera, dict):
            return {"error": "Parking data is unavailable"}
        occupied = payload.get("occupied")
        vacant = payload.get("vacant")
        total = payload.get("total")
        if not all(isinstance(value, (int, float)) for value in (occupied, vacant, total)):
            return {"error": "Parking data is unavailable"}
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
    """Get one slot's status and timing information."""
    try:
        payload, error = _get_json("/api/parking/status")
        if error is not None:
            return error
        slots = payload.get("slots") if payload is not None else None
        if not isinstance(slots, list):
            return {"error": "Parking data is unavailable"}
        for slot in slots:
            if isinstance(slot, dict) and slot.get("slot_id") == slot_id:
                status = slot.get("status")
                return {
                    "slot_id": slot_id,
                    "status": status,
                    "confirmed_since": _local_time(slot.get("confirmed_since")),
                    "last_overlap": _local_time(slot.get("last_overlap")),
                    "count": 1,
                    "summary": f"Slot {slot_id} is {status}.",
                }
        return {"error": f"Slot '{slot_id}' does not exist"}
    except Exception:
        return {"error": "Parking data is unavailable"}


def list_occupied_slots() -> dict[str, Any]:
    """List IDs of currently occupied slots."""
    try:
        payload, error = _get_json("/api/parking/status")
        if error is not None:
            return error
        slots = payload.get("slots") if payload is not None else None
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


def get_history(limit: int = 20) -> dict[str, Any]:
    """Get recent parking changes with event times in local time."""
    try:
        if isinstance(limit, bool) or not isinstance(limit, int):
            return {"error": "Invalid history limit"}
        events, error = _history_events(limit)
        if error is not None:
            return error
        history = [
            {
                "slot_id": event.get("slot_id"),
                "old": event.get("old"),
                "new": event.get("new"),
                "time": _local_time(event.get("at")),
            }
            for event in events or []
        ]
        return {
            "events": history,
            "count": len(history),
            "summary": f"{len(history)} parking changes in recent history.",
        }
    except Exception:
        return {"error": "Parking history is unavailable"}


def get_live_lot_snapshot() -> dict[str, Any]:
    """Collect a compact live lot snapshot for chat grounding."""
    status_payload, status_error = _get_json("/api/parking/status")
    if status_error is not None or status_payload is None:
        return {"error": "Parking data is unavailable"}
    slots = status_payload.get("slots")
    if not isinstance(slots, list):
        return {"error": "Parking data is unavailable"}
    vacant_ids = [
        slot.get("slot_id")
        for slot in slots
        if isinstance(slot, dict) and slot.get("status") == "vacant"
    ]
    occupied_ids = [
        slot.get("slot_id")
        for slot in slots
        if isinstance(slot, dict) and slot.get("status") == "occupied"
    ]
    warning_ids = [
        slot.get("slot_id")
        for slot in slots
        if isinstance(slot, dict) and slot.get("status") == "warning"
    ]
    camera = status_payload.get("camera")
    frame_age_ms = camera.get("frame_age_ms") if isinstance(camera, dict) else None
    history: dict[str, Any] = {"error": "Parking history is unavailable"}
    try:
        history = get_history(20)
    except Exception:
        pass
    return {
        "vacant_ids": vacant_ids,
        "occupied_ids": occupied_ids,
        "warning_ids": warning_ids,
        "totals": {
            "total": status_payload.get("total"),
            "occupied": status_payload.get("occupied"),
            "vacant": status_payload.get("vacant"),
        },
        "frame_age_ms": frame_age_ms,
        "recent_history": history,
    }


def get_busiest_hours(days: int = 1) -> dict[str, Any]:
    """Count parking changes by local hour over recent days."""
    try:
        if isinstance(days, bool) or not isinstance(days, int):
            return {"error": "Invalid day count"}
        safe_days = max(1, days)
        events, error = _history_events(MAX_HISTORY)
        if error is not None:
            return error
        now = datetime.now().astimezone()
        cutoff = now - timedelta(days=safe_days)
        counts = [0] * 24
        for event in events or []:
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


_TOOL_FUNCTIONS: tuple[Callable[..., dict[str, Any]], ...] = (
    get_parking_status,
    get_slot,
    list_occupied_slots,
    get_history,
    get_busiest_hours,
)
_PARAMETER_BOUNDS: dict[tuple[str, str], dict[str, int]] = {
    ("get_history", "limit"): {"minimum": 0, "maximum": MAX_HISTORY},
    ("get_busiest_hours", "days"): {"minimum": 1},
}


def _ollama_schema(function: Callable[..., dict[str, Any]]) -> dict[str, Any]:
    hints = get_type_hints(function)
    properties: dict[str, dict[str, Any]] = {}
    required: list[str] = []
    for parameter in inspect.signature(function).parameters.values():
        annotation = hints.get(parameter.name, str)
        json_type = "integer" if annotation is int else "string"
        property_schema: dict[str, Any] = {"type": json_type}
        property_schema.update(
            _PARAMETER_BOUNDS.get((function.__name__, parameter.name), {})
        )
        properties[parameter.name] = property_schema
        if parameter.default is inspect.Parameter.empty:
            required.append(parameter.name)
    return {
        "type": "function",
        "function": {
            "name": function.__name__,
            "description": inspect.getdoc(function) or function.__name__,
            "parameters": {
                "type": "object",
                "properties": properties,
                "required": required,
            },
        },
    }


TOOL_SCHEMAS: list[dict[str, Any]] = [
    _ollama_schema(function) for function in _TOOL_FUNCTIONS
]