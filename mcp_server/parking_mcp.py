"""Read-only MCP tools for the parking-monitoring API."""

from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
from mcp.server.fastmcp import FastMCP


API_URL = os.environ.get(
    "PARKING_API_URL",
    "http://192.168.100.110:8000",
).rstrip("/")
REQUEST_TIMEOUT_SECONDS = 5.0

mcp = FastMCP("parking-monitoring")


def _get_json(
    path: str,
    params: dict[str, int] | None = None,
) -> tuple[Any | None, dict[str, str] | None]:
    try:
        response = httpx.get(
            f"{API_URL}{path}",
            params=params,
            timeout=REQUEST_TIMEOUT_SECONDS,
        )
    except httpx.RequestError:
        return None, {"error": "Parking API unreachable"}

    try:
        response.raise_for_status()
    except httpx.HTTPStatusError:
        return None, {"error": "Parking API request failed"}

    try:
        return response.json(), None
    except ValueError:
        return None, {"error": "Parking API returned invalid data"}


def _local_time(value: object) -> str | None:
    if value is None:
        return None

    if isinstance(value, (int, float)) and not isinstance(value, bool):
        timestamp = datetime.fromtimestamp(value, timezone.utc)
    elif isinstance(value, str):
        timestamp_text = value[:-1] + "+00:00" if value.endswith("Z") else value
        timestamp = datetime.fromisoformat(timestamp_text)
        if timestamp.tzinfo is None:
            timestamp = timestamp.replace(tzinfo=timezone.utc)
    else:
        raise ValueError("Parking API returned an invalid timestamp")

    return timestamp.astimezone().isoformat()


def _history_events(
    limit: int,
) -> tuple[list[dict[str, Any]] | None, dict[str, str] | None]:
    payload, error = _get_json(
        "/api/parking/history",
        {"limit": max(0, min(limit, 500))},
    )
    if error is not None:
        return None, error
    if not isinstance(payload, dict) or not isinstance(payload.get("events"), list):
        return None, {"error": "Parking API returned invalid data"}

    events = payload["events"]
    if not all(isinstance(event, dict) for event in events):
        return None, {"error": "Parking API returned invalid data"}
    return events, None


@mcp.tool()
def get_parking_status() -> dict[str, Any]:
    """Get current parking totals and camera health."""
    payload, error = _get_json("/api/parking/status")
    if error is not None:
        return error
    if not isinstance(payload, dict) or not isinstance(payload.get("camera"), dict):
        return {"error": "Parking API returned invalid data"}

    camera = payload["camera"]
    return {
        "occupied": payload.get("occupied"),
        "vacant": payload.get("vacant"),
        "total": payload.get("total"),
        "inference_ms": payload.get("inference_ms"),
        "camera_connected": camera.get("connected"),
        "frame_age_ms": camera.get("frame_age_ms"),
    }


@mcp.tool()
def get_slot(slot_id: str) -> dict[str, Any]:
    """Get one slot's status and timing information."""
    payload, error = _get_json("/api/parking/status")
    if error is not None:
        return error
    if not isinstance(payload, dict) or not isinstance(payload.get("slots"), list):
        return {"error": "Parking API returned invalid data"}

    for slot in payload["slots"]:
        if isinstance(slot, dict) and slot.get("slot_id") == slot_id:
            return {
                "slot_id": slot_id,
                "status": slot.get("status"),
                "confirmed_since": _local_time(slot.get("confirmed_since")),
                "last_overlap": slot.get("last_overlap"),
            }
    return {"error": f"Slot '{slot_id}' does not exist"}


@mcp.tool()
def list_occupied_slots() -> dict[str, Any]:
    """List IDs of currently occupied slots."""
    payload, error = _get_json("/api/parking/status")
    if error is not None:
        return error
    if not isinstance(payload, dict) or not isinstance(payload.get("slots"), list):
        return {"error": "Parking API returned invalid data"}

    occupied = [
        slot["slot_id"]
        for slot in payload["slots"]
        if isinstance(slot, dict)
        and slot.get("status") == "occupied"
        and isinstance(slot.get("slot_id"), str)
    ]
    return {"occupied_slots": occupied}


@mcp.tool()
def get_history(limit: int = 50) -> dict[str, Any]:
    """Get recent parking changes, with event times in local time."""
    events, error = _history_events(limit)
    if error is not None:
        return error

    return {
        "events": [
            {
                "slot_id": event.get("slot_id"),
                "old": event.get("old"),
                "new": event.get("new"),
                "time": _local_time(event.get("at")),
            }
            for event in events or []
        ]
    }


@mcp.tool()
def get_busiest_hours(days: int = 1) -> dict[str, Any]:
    """Count parking changes by local hour over the requested recent days."""
    safe_days = max(1, days)
    events, error = _history_events(500)
    if error is not None:
        return error

    now = datetime.now().astimezone()
    cutoff = now - timedelta(days=safe_days)
    counts = [0] * 24
    for event in events or []:
        timestamp = event.get("at")
        if timestamp is None:
            continue
        local_time = datetime.fromisoformat(_local_time(timestamp) or "")
        if cutoff <= local_time <= now:
            counts[local_time.hour] += 1

    return {
        "days": safe_days,
        "counts_by_hour": [
            {"hour": hour, "count": count}
            for hour, count in enumerate(counts)
        ],
    }


if __name__ == "__main__":
    mcp.run(transport="stdio")
