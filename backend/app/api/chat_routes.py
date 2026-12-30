"""HTTP endpoint for the assistant."""

import asyncio
import json
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.chat.assistant import ask, ask_stream
from app.core.config import get_settings
from app.core.security import CHAT_STREAM_RATE_LIMIT, enforce_rate_limit, require_api_auth


router = APIRouter()


class ChatRequest(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    mode: str = Field(default="lot+general")
    messages: list[dict[str, Any]] | None = None


def _validate(payload: ChatRequest) -> None:
    if not payload.question.strip():
        raise HTTPException(status_code=422, detail="Question must not be empty.")
    if payload.mode not in ("lot+general", "general"):
        raise HTTPException(status_code=422, detail="Invalid chat mode.")


@router.post("/api/chat")
async def chat(payload: ChatRequest) -> dict[str, object]:
    _validate(payload)
    try:
        result = await asyncio.wait_for(
            asyncio.to_thread(ask, payload.question, payload.mode),
            timeout=60,
        )
    except asyncio.TimeoutError:
        raise HTTPException(
            status_code=504,
            detail="The assistant timed out. Please try again.",
        ) from None
    return {**result, "model": get_settings().CHAT_MODEL}


@router.post("/api/chat/stream")
async def chat_stream(request: Request, payload: ChatRequest) -> StreamingResponse:
    require_api_auth(request)
    enforce_rate_limit(request, "chat_stream", CHAT_STREAM_RATE_LIMIT)
    _validate(payload)
    model = get_settings().CHAT_MODEL

    def events():
        try:
            for event in ask_stream(
                payload.question,
                payload.mode,
                payload.messages,
            ):
                yield json.dumps(event, ensure_ascii=False) + "\n"
        except Exception:
            fallback = {
                "type": "done",
                "answer": "The assistant could not answer right now. Please try again.",
                "tools_used": [],
                "model": model,
            }
            yield json.dumps(fallback, ensure_ascii=False) + "\n"

    return StreamingResponse(
        events(),
        media_type="application/x-ndjson",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
