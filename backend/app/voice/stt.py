import httpx

from app.core.config import get_settings

_DEEPGRAM_URL = "https://api.deepgram.com/v1/listen"
_TIMEOUT_SECONDS = 10.0


async def transcribe(audio: bytes, content_type: str) -> str:
    settings = get_settings()
    async with httpx.AsyncClient(timeout=_TIMEOUT_SECONDS) as client:
        response = await client.post(
            _DEEPGRAM_URL,
            params={
                "model": "nova-2",
                "smart_format": "true",
                "language": settings.DEEPGRAM_LANGUAGE,
            },
            headers={
                "Authorization": f"Token {settings.DEEPGRAM_API_KEY}",
                "Content-Type": content_type,
            },
            content=audio,
        )
        response.raise_for_status()
        payload: object = response.json()

    if not isinstance(payload, dict):
        raise ValueError("Invalid transcription response.")
    results = payload.get("results")
    if not isinstance(results, dict):
        raise ValueError("Invalid transcription response.")
    channels = results.get("channels")
    if not isinstance(channels, list) or not channels or not isinstance(channels[0], dict):
        raise ValueError("Invalid transcription response.")
    alternatives = channels[0].get("alternatives")
    if not isinstance(alternatives, list) or not alternatives or not isinstance(alternatives[0], dict):
        raise ValueError("Invalid transcription response.")
    transcript = alternatives[0].get("transcript")
    if not isinstance(transcript, str):
        raise ValueError("Invalid transcription response.")
    return transcript
