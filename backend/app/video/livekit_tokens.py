import json

from livekit import api

from app.core.config import get_settings

_ALLOWED_ICE_SCHEMES = frozenset({"stun", "turn", "turns"})


def _valid_url(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    candidate = value.strip()
    if not candidate or any(char.isspace() for char in candidate) or "," in candidate:
        return None
    scheme, separator, rest = candidate.partition(":")
    if not separator or scheme.lower() not in _ALLOWED_ICE_SCHEMES:
        return None
    authority = rest[2:] if rest.startswith("//") else rest.split("/", 1)[0]
    host = authority.rsplit("@", 1)[-1].split(":", 1)[0].strip("[]")
    if not host:
        return None
    return candidate


def configured_ice_servers() -> list[dict[str, object]]:
    settings = get_settings()
    raw = settings.LIVEKIT_ICE_SERVERS.strip()
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        entries: list[object] = [part.strip() for part in raw.split(",") if part.strip()]
    else:
        entries = parsed if isinstance(parsed, list) else []
    servers: list[dict[str, object]] = []
    for entry in entries:
        if isinstance(entry, str):
            url = _valid_url(entry)
            if url:
                servers.append({"urls": url})
            continue
        if not isinstance(entry, dict):
            continue
        raw_urls = entry.get("urls")
        candidates = raw_urls if isinstance(raw_urls, list) else [raw_urls]
        valid_urls: list[str] = []
        for candidate in candidates:
            url = _valid_url(candidate)
            if url:
                valid_urls.append(url)
        if not valid_urls:
            continue
        server: dict[str, object] = {"urls": valid_urls}
        if isinstance(entry.get("username"), str):
            server["username"] = entry["username"]
        if isinstance(entry.get("credential"), str):
            server["credential"] = entry["credential"]
        servers.append(server)
    return servers


def viewer_token(identity: str, room: str) -> str:
    settings = get_settings()
    return (
        api.AccessToken(
            settings.LIVEKIT_API_KEY,
            settings.LIVEKIT_API_SECRET,
        )
        .with_identity(identity)
        .with_grants(
            api.VideoGrants(
                room_join=True,
                room=room,
                can_publish=False,
                can_subscribe=True,
                can_publish_data=False,
            )
        )
        .to_jwt()
    )
