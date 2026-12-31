import secrets

import jwt
from fastapi import HTTPException, Request

from app.core.config import get_settings
from app.core.epoch import read_epoch

SESSION_COOKIE_NAMES = (
    "__Secure-authjs.session-token",
    "authjs.session-token",
)


def _session_token(request: Request) -> str | None:
    for name in SESSION_COOKIE_NAMES:
        value = request.cookies.get(name)
        if value:
            return value
        chunks: list[str] = []
        while chunk := request.cookies.get(f"{name}.{len(chunks)}"):
            chunks.append(chunk)
        if chunks:
            return "".join(chunks)
    return None


def session_claims(request: Request) -> dict[str, object]:
    settings = get_settings()
    authorization = request.headers.get("authorization")
    if authorization is not None:
        scheme, _, token = authorization.partition(" ")
        if scheme.lower() != "bearer" or not token.strip():
            raise HTTPException(status_code=401, detail="Authentication required.")
        token = token.strip()
    else:
        token = _session_token(request)

    if not token or not settings.AUTH_SECRET:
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

    epoch = payload.get("epoch")
    current = read_epoch()
    if not isinstance(epoch, str) or not current or not secrets.compare_digest(
        epoch.encode(), current.encode()
    ):
        raise HTTPException(status_code=401, detail="Authentication required.")

    return payload


async def require_admin(request: Request) -> None:
    payload = session_claims(request)
    email = payload.get("email")
    admin_email = get_settings().ADMIN_EMAIL.strip().lower()
    if (
        payload.get("status") == "disabled"
        or not admin_email
        or not isinstance(email, str)
        or email.strip().lower() != admin_email
    ):
        raise HTTPException(status_code=403, detail="Admin access required.")
