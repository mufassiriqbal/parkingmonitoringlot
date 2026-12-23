import asyncio
import logging
import threading

from livekit import api

from app.core.config import get_settings


logger = logging.getLogger(__name__)
_ingress_lock = threading.Lock()


def _validated_ingress(
    room: str,
    base_url: str,
    stream_key: str,
) -> tuple[str, str]:
    if not base_url.startswith("rtmp://") or not stream_key:
        raise RuntimeError(
            "Invalid RTMP ingress configuration for room {!r}".format(room)
        )
    logger.info("RTMP ingress for room %s: %s", room, base_url)
    return base_url, stream_key


async def _list_ingresses(
    client: api.LiveKitAPI,
    room: str,
) -> list[api.IngressInfo]:
    request = api.ListIngressRequest(room_name=room)
    try:
        response = await client.ingress.list_ingress(request)
    except Exception:
        raise RuntimeError(
            "Failed to list LiveKit ingresses for room {!r}".format(room)
        ) from None
    return response.items


async def _create_ingress(
    client: api.LiveKitAPI,
    room: str,
    name: str,
    base_url: str,
) -> tuple[str, str]:
    ingress = await client.ingress.create_ingress(
        api.CreateIngressRequest(
            input_type=api.IngressInput.RTMP_INPUT,
            name=name,
            room_name=room,
            participant_identity="{}-bridge".format(name),
            participant_name=name,
        )
    )
    return _validated_ingress(room, base_url, ingress.stream_key)


async def _ensure_ingress(room: str, name: str) -> tuple[str, str]:
    settings = get_settings()
    base_url = settings.LIVEKIT_RTMP_URL.rstrip("/")
    client = api.LiveKitAPI(
        settings.LIVEKIT_URL,
        settings.LIVEKIT_API_KEY,
        settings.LIVEKIT_API_SECRET,
    )
    try:
        for ingress in await _list_ingresses(client, room):
            if ingress.input_type == api.IngressInput.RTMP_INPUT:
                if not ingress.stream_key:
                    await client.ingress.delete_ingress(
                        api.DeleteIngressRequest(ingress_id=ingress.ingress_id)
                    )
                    return await _create_ingress(client, room, name, base_url)
                return _validated_ingress(room, base_url, ingress.stream_key)

        return await _create_ingress(client, room, name, base_url)
    finally:
        await client.aclose()


async def _recreate_ingress(room: str, name: str) -> tuple[str, str]:
    settings = get_settings()
    base_url = settings.LIVEKIT_RTMP_URL.rstrip("/")
    client = api.LiveKitAPI(
        settings.LIVEKIT_URL,
        settings.LIVEKIT_API_KEY,
        settings.LIVEKIT_API_SECRET,
    )
    try:
        for ingress in await _list_ingresses(client, room):
            await client.ingress.delete_ingress(
                api.DeleteIngressRequest(ingress_id=ingress.ingress_id)
            )
        return await _create_ingress(client, room, name, base_url)
    finally:
        await client.aclose()


def ensure_ingress(room: str, name: str) -> tuple[str, str]:
    with _ingress_lock:
        return asyncio.run(_ensure_ingress(room, name))


def recreate_ingress(room: str, name: str) -> tuple[str, str]:
    with _ingress_lock:
        return asyncio.run(_recreate_ingress(room, name))
