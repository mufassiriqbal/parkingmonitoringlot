import secrets

from fastapi import APIRouter

from app.core.config import get_settings
from app.video.livekit_tokens import viewer_token


router = APIRouter()


@router.get("/api/livekit/token")
async def livekit_viewer_token() -> dict[str, str]:
    settings = get_settings()
    identity = "viewer-{}".format(secrets.token_hex(2))
    return {
        "token": viewer_token(identity, settings.LIVEKIT_ROOM),
        "url": settings.LIVEKIT_URL,
        "room": settings.LIVEKIT_ROOM,
    }
