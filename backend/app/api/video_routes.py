import ipaddress
import secrets
from urllib.parse import urlsplit

from fastapi import APIRouter, Query, Request

from app.core.config import get_settings
from app.core.security import LIVEKIT_TOKEN_RATE_LIMIT, enforce_rate_limit, require_api_auth
from app.video.livekit_tokens import configured_ice_servers, viewer_token


router = APIRouter()


def _is_lan_host(host: str) -> bool:
    candidate = host.strip().lower().strip("[]")
    if not candidate:
        return False
    if candidate in {"localhost", "0.0.0.0", "::1"} or candidate.endswith(".local"):
        return True
    try:
        address = ipaddress.ip_address(candidate)
    except ValueError:
        return False
    return (
        address.is_private
        or address.is_loopback
        or address.is_link_local
        or address.is_unspecified
    )


def _is_lan_url(url: str) -> bool:
    try:
        parsed = urlsplit(url)
    except ValueError:
        return True
    return _is_lan_host(parsed.hostname or "")


@router.get("/api/livekit/token")
async def livekit_viewer_token(
    request: Request,
    camera_id: str | None = Query(
        default=None,
        max_length=64,
        pattern=r"^[A-Za-z0-9_-]*$",
    ),
) -> dict[str, object]:
    require_api_auth(request)
    enforce_rate_limit(request, "livekit_token", LIVEKIT_TOKEN_RATE_LIMIT)
    settings = get_settings()
    identity = "viewer-{}".format(secrets.token_hex(2))
    host = request.headers.get("host", "").split(":", 1)[0].strip().strip("[]").lower()
    local_host = host in {"", "localhost", "127.0.0.1", "::1"}
    public_url = settings.LIVEKIT_PUBLIC_URL.strip()
    candidate_url = settings.LIVEKIT_URL.strip()
    external_request = bool(host) and not local_host

    if public_url and not _is_lan_url(public_url) and not local_host:
        livekit_url = public_url
    elif external_request and _is_lan_url(candidate_url):
        forwarded_proto = request.headers.get(
            "x-forwarded-proto", request.url.scheme
        ).split(",")[0].strip().lower()
        scheme = "wss" if forwarded_proto == "https" else "ws"
        livekit_url = f"{scheme}://{host}/livekit"
    else:
        livekit_url = candidate_url

    response: dict[str, object] = {
        "token": viewer_token(identity, settings.LIVEKIT_ROOM),
        "url": livekit_url,
        "room": settings.LIVEKIT_ROOM,
    }
    ice_servers = configured_ice_servers()
    if ice_servers:
        response["iceServers"] = ice_servers
    return response
