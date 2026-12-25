"""HTTP endpoint for the parking assistant."""

import asyncio

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.chat.assistant import ask
from app.core.config import get_settings


router = APIRouter()


class ChatRequest(BaseModel):
    question: str = Field(min_length=1, max_length=500)


@router.post("/api/chat")
async def chat(payload: ChatRequest) -> dict[str, object]:
    if not payload.question.strip():
        raise HTTPException(status_code=422, detail="Question must not be empty.")
    try:
        result = await asyncio.wait_for(
            asyncio.to_thread(ask, payload.question),
            timeout=60,
        )
    except asyncio.TimeoutError:
        raise HTTPException(
            status_code=504,
            detail="The assistant timed out. Please try again.",
        ) from None
    return {**result, "model": get_settings().CHAT_MODEL}