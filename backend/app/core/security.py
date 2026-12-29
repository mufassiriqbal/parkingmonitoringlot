import hashlib
import math
import secrets
import time
from collections import deque
from threading import Lock

from fastapi import HTTPException, Request, WebSocket

from app.core.config import get_settings

API_AUTH_COOKIE = "omnisight_auth"
RATE_LIMIT_WINDOW_SECONDS = 60.0
CHAT_STREAM_RATE_LIMIT = 20
LIVEKIT_TOKEN_RATE_LIMIT = 30
_MAX_BUCKETS = 500

_buckets: dict[str, deque[float]] = {}
_lock = Lock()


def client_ip(request: Request | WebSocket) -> str:
    forwarded_for = request.headers.get("x-forwarded-for", "")
    if forwarded_for:
        candidate = forwarded_for.rsplit(",", 1)[-1].strip()
        if candidate:
            return candidate
    client = request.client
    return client.host if client else "unknown"


def _candidate_token(request: Request | WebSocket) -> str:
    authorization = request.headers.get("authorization", "")
    scheme, separator, bearer = authorization.partition(" ")
    if separator and scheme.lower() == "bearer":
        return bearer.strip()
    cookie = request.cookies.get(API_AUTH_COOKIE, "")
    return cookie.strip()


def _token_matches(candidate: str, expected: str) -> bool:
    return bool(candidate) and secrets.compare_digest(
        candidate.encode("utf-8"),
        expected.encode("utf-8"),
    )


def verify_api_auth(request: Request | WebSocket) -> bool:
    expected = get_settings().API_AUTH_TOKEN
    if not expected:
        return True
    return _token_matches(_candidate_token(request), expected)


def require_api_auth(request: Request) -> None:
    expected = get_settings().API_AUTH_TOKEN
    if not expected:
        return
    candidate = _candidate_token(request)
    if not candidate:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if not _token_matches(candidate, expected):
        raise HTTPException(status_code=403, detail="Invalid authentication token.")


def enforce_rate_limit(request: Request, scope: str, limit: int) -> None:
    now = time.monotonic()
    cutoff = now - RATE_LIMIT_WINDOW_SECONDS
    expected = get_settings().API_AUTH_TOKEN
    candidate = _candidate_token(request)
    principal = client_ip(request)
    if expected and _token_matches(candidate, expected):
        principal = f"{principal}:{hashlib.sha256(expected.encode('utf-8')).hexdigest()[:12]}"

    key = f"{scope}:{principal}"
    with _lock:
        timestamps = _buckets.setdefault(key, deque())
        while timestamps and timestamps[0] <= cutoff:
            timestamps.popleft()
        if len(timestamps) >= limit:
            retry_after = max(
                1,
                math.ceil(timestamps[0] + RATE_LIMIT_WINDOW_SECONDS - now),
            )
            raise HTTPException(
                status_code=429,
                detail="Too many requests. Please try again shortly.",
                headers={"Retry-After": str(retry_after)},
            )
        timestamps.append(now)
        if len(_buckets) > _MAX_BUCKETS:
            for stale_key in list(_buckets):
                bucket = _buckets[stale_key]
                if not bucket or bucket[-1] <= cutoff:
                    del _buckets[stale_key]
