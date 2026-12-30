import jwt
from fastapi import HTTPException, Request

from app.core.config import get_settings

SESSION_COOKIE_NAMES = (
    "__Secure-authjs.session-token",
    "authjs.session-token",
)


def _session_token(request: Request) -> str | None:
    for name in SESSION_COOKIE_NAMES:
        value = request.cookies.get(name)
        if value:
            return value
    return None


def _session_payload(request: Request) -> dict[str, object]:
    settings = get_settings()
    if not settings.AUTH_SECRET:
        raise HTTPException(status_code=401, detail="Authentication required.")
    token = _session_token(request)
    if not token:
        raise HTTPException(status_code=401, detail="Authentication required.")
    try:
        payload = jwt.decode(
            token,
            settings.AUTH_SECRET,
            algorithms=["HS256"],
            options={"require": ["exp"]},
        )
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Authentication required.") from None
    return payload


async def require_admin(request: Request) -> None:
    payload = _session_payload(request)
    role = payload.get("role")
    if not isinstance(role, str) or role.strip().lower() != "admin":
        raise HTTPException(status_code=403, detail="Admin access required.")
