from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, HTTPException, Request, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.api.auth_guard import session_claims
from app.core.security import require_api_auth
from app.voice.stt import transcribe
from app.voice.tts import stream_speech

router = APIRouter()
_MAX_BYTES = 5 * 1024 * 1024
_SUFFIXES = {
    "audio/webm": ".webm",
    "audio/wav": ".wav",
    "audio/x-wav": ".wav",
    "audio/ogg": ".ogg",
    "audio/mp4": ".mp4",
}


def _require_user(request: Request) -> None:
    claims = session_claims(request)
    if not claims.get("email") or claims.get("status") == "disabled":
        raise HTTPException(401, "Authentication required.")
    require_api_auth(request)


@router.post("/api/voice/transcribe", dependencies=[Depends(_require_user)])
async def transcribe_audio(audio: UploadFile) -> dict[str, str]:
    mime = (audio.content_type or "").split(";", 1)[0].strip().lower()
    suffix = _SUFFIXES.get(mime)
    if suffix is None:
        raise HTTPException(415, "Unsupported audio format.")
    if audio.size is not None and audio.size > _MAX_BYTES:
        raise HTTPException(413, "Audio exceeds 5 MB.")
    data = await audio.read(_MAX_BYTES + 1)
    if len(data) > _MAX_BYTES:
        raise HTTPException(413, "Audio exceeds 5 MB.")
    if not data:
        raise HTTPException(422, "Audio is empty.")

    try:
        text = await transcribe(data, mime)
    except Exception:
        raise HTTPException(503, "Transcription unavailable.") from None
    return {"text": text}


class SpeakRequest(BaseModel):
    text: str


async def _checked_speech(text: str) -> AsyncIterator[bytes]:
    speech = stream_speech(text)
    try:
        first_chunk = await anext(speech)
    except StopAsyncIteration:
        return
    yield first_chunk
    async for chunk in speech:
        yield chunk


@router.post("/api/voice/speak", dependencies=[Depends(_require_user)])
async def speak(request: SpeakRequest) -> StreamingResponse:
    text = request.text.strip()
    if not text or len(text) > 500:
        raise HTTPException(422, "Text must contain 1 to 500 characters.")
    try:
        stream = _checked_speech(text)
        first_chunk = await anext(stream)
    except Exception:
        raise HTTPException(503, "Speech unavailable.") from None

    async def response_body() -> AsyncIterator[bytes]:
        yield first_chunk
        async for chunk in stream:
            yield chunk

    return StreamingResponse(
        response_body(), media_type="audio/mpeg", headers={"Cache-Control": "no-store"}
    )
