import asyncio

from livekit import api

from app.core.config import get_settings


async def _ensure_ingress(room: str, name: str) -> tuple[str, str]:
    settings = get_settings()
    client = api.LiveKitAPI(
        settings.LIVEKIT_URL,
        settings.LIVEKIT_API_KEY,
        settings.LIVEKIT_API_SECRET,
    )
    try:
        response = await client.ingress.list_ingress(
            api.ListIngressRequest(room_name=room)
        )
        for ingress in response.items:
            if ingress.input_type == api.IngressInput.RTMP_INPUT:
                return ingress.url, ingress.stream_key

        ingress = await client.ingress.create_ingress(
            api.CreateIngressRequest(
                input_type=api.IngressInput.RTMP_INPUT,
                name=name,
                room_name=room,
                participant_identity="{}-bridge".format(name),
                participant_name=name,
            )
        )
        return ingress.url, ingress.stream_key
    finally:
        await client.aclose()


def ensure_ingress(room: str, name: str) -> tuple[str, str]:
    return asyncio.run(_ensure_ingress(room, name))
