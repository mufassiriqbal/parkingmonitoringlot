"""HTTP endpoint for the assistant."""

import asyncio
import json
from collections.abc import Iterator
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

    def events() -> Iterator[str]:
        try:
            for event in ask_stream(payload.question, payload.mode, payload.messages):
                if event["type"] == "delta":
                    data = {"delta": event["content"]}
                else:
                    data = {"done": True, "tools_used": event["tools_used"]}
                yield f"data: {json.dumps(data, ensure_ascii=False)}\n\n"
        except Exception:
            yield 'data: {"error":"The assistant could not answer right now. Please try again."}\n\n'

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "X-Chat-Model": get_settings().CHAT_MODEL,
        },
    )
