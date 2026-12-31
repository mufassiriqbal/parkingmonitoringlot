from collections.abc import AsyncIterator

import httpx

from app.core.config import get_settings

_DEEPGRAM_URL = "https://api.deepgram.com/v1/speak"
_TIMEOUT_SECONDS = 10.0


async def stream_speech(text: str) -> AsyncIterator[bytes]:
    settings = get_settings()
    async with httpx.AsyncClient(timeout=_TIMEOUT_SECONDS) as client:
        async with client.stream(
            "POST",
            _DEEPGRAM_URL,
            params={"model": settings.TTS_VOICE, "encoding": "mp3"},
            headers={
                "Authorization": f"Token {settings.DEEPGRAM_API_KEY}",
                "Content-Type": "application/json",
            },
            json={"text": text},
        ) as response:
            response.raise_for_status()
            async for chunk in response.aiter_bytes(chunk_size=4096):
                if chunk:
                    yield chunk
