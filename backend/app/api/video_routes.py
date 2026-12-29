import secrets

from fastapi import APIRouter, Request

from app.core.config import get_settings
from app.video.livekit_tokens import viewer_token


router = APIRouter()


@router.get("/api/livekit/token")
async def livekit_viewer_token(request: Request) -> dict[str, str]:
    settings = get_settings()
    identity = "viewer-{}".format(secrets.token_hex(2))
    host = request.headers.get("host", "").split(":", 1)[0].lower()
    livekit_url = settings.LIVEKIT_URL
    if settings.LIVEKIT_PUBLIC_URL and host not in {"localhost", "127.0.0.1"}:
        livekit_url = settings.LIVEKIT_PUBLIC_URL
    return {
        "token": viewer_token(identity, settings.LIVEKIT_ROOM),
        "url": livekit_url,
        "room": settings.LIVEKIT_ROOM,
    }
