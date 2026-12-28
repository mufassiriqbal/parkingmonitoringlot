"""Ollama-backed chat orchestration for read-only parking tools."""

from __future__ import annotations

import json
import re
from typing import Any

import ollama

from app.chat.tools import (
    TOOL_SCHEMAS,
    get_busiest_hours,
    get_history,
    get_parking_status,
    get_slot,
    list_occupied_slots,
)
from app.core.config import get_settings


SYSTEM_PROMPT = (
    "Answer questions about the parking lot using the tools. Use a tool for "
    "every question about current or past state. Only state numbers the tools "
    "return. Keep answers short. Never count or list items yourself. Quote "
    "numbers and lists exactly as the tools return them."
)
MAX_TOOL_ITERATIONS = 6
_TOOL_FUNCTIONS = {
    "get_parking_status": get_parking_status,
    "get_slot": get_slot,
    "list_occupied_slots": list_occupied_slots,
    "get_history": get_history,
    "get_busiest_hours": get_busiest_hours,
}
_NUMBER_PATTERN = re.compile(r"(?<![A-Za-z])\d[\d,]*(?:\.\d+)?")


def _field(value: Any, name: str, default: Any = None) -> Any:
    if isinstance(value, dict):
        return value.get(name, default)
    return getattr(value, name, default)


def _normalize_arguments(arguments: Any) -> dict[str, Any]:
    if isinstance(arguments, str):
        arguments = json.loads(arguments)
    if not isinstance(arguments, dict):
        raise ValueError("Tool arguments must be an object")
    return arguments


def _number_tokens(value: Any) -> set[str]:
    text = json.dumps(value, ensure_ascii=False, default=str)
    return {match.replace(",", "") for match in _NUMBER_PATTERN.findall(text)}


def _answer_uses_only_tool_numbers(answer: str, tool_results: list[dict[str, Any]]) -> bool:
    returned_numbers: set[str] = set()
    for result in tool_results:
        returned_numbers.update(_number_tokens(result))
    answer_numbers = {
        match.replace(",", "") for match in _NUMBER_PATTERN.findall(answer)
    }
    return answer_numbers.issubset(returned_numbers)


def _direct_tool_answer(
    tool_name: str,
    tool: Any,
) -> dict[str, Any]:
    result = tool()
    answer = result.get("summary") or result.get("error")
    return {
        "answer": answer or "Parking data is unavailable.",
        "tools_used": [tool_name],
    }


def _question_intent(question: str) -> str | None:
    normalized = " ".join(re.findall(r"[a-z]+", question.lower()))
    words = set(normalized.split())

    if words.intersection({"free", "vacant", "empty", "available"}) or (
        "how many" in normalized
    ):
        return "get_parking_status"
    if words.intersection({"occupied", "taken"}) or "which slots" in normalized:
        return "list_occupied_slots"
    if words.intersection({"busiest", "peak"}):
        return "get_busiest_hours"
    return None


def ask(question: str) -> dict[str, Any]:
    """Answer one question using at most six Ollama tool-call rounds."""
    intent = _question_intent(question)
    if intent == "get_parking_status":
        return _direct_tool_answer(intent, get_parking_status)
    if intent == "list_occupied_slots":
        return _direct_tool_answer(intent, list_occupied_slots)
    if intent == "get_busiest_hours":
        return _direct_tool_answer(intent, get_busiest_hours)

    settings = get_settings()
    messages: list[Any] = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": question},
    ]
    tools_used: list[str] = []
    tool_results: list[dict[str, Any]] = []

    for iteration in range(MAX_TOOL_ITERATIONS):
        try:
            response = ollama.chat(
                model=settings.CHAT_MODEL,
                messages=messages,
                tools=TOOL_SCHEMAS,
            )
        except Exception:
            return {
                "answer": (
                    "Could not connect to Ollama or load the model. Start it with "
                    "'ollama serve' or download the configured model with "
                    "'ollama pull <model>'."
                ),
                "tools_used": tools_used,
            }

        message = _field(response, "message", {})
        content = _field(message, "content", "")
        calls = _field(message, "tool_calls", None) or []
        if not calls:
            if not tools_used:
                return {
                    "answer": "I need parking data from a tool to answer that question.",
                    "tools_used": tools_used,
                }
            answer = content if isinstance(content, str) else ""
            summaries = [
                result["summary"]
                for result in tool_results
                if isinstance(result.get("summary"), str)
            ]
            if summaries:
                authoritative_summary = " ".join(summaries)
                if answer != authoritative_summary:
                    answer = authoritative_summary
            if not _answer_uses_only_tool_numbers(answer, tool_results):
                answer = "I couldn't form an answer using only the returned parking data."
            return {"answer": answer, "tools_used": tools_used}

        messages.append(message)
        for call in calls:
            function = _field(call, "function", {})
            name = _field(function, "name", "")
            raw_arguments = _field(function, "arguments", {})
            if not isinstance(name, str) or name not in _TOOL_FUNCTIONS:
                result: dict[str, Any] = {"error": "Unknown tool"}
            else:
                try:
                    arguments = _normalize_arguments(raw_arguments)
                    result = _TOOL_FUNCTIONS[name](**arguments)
                except Exception:
                    result = {"error": "Invalid tool arguments"}
                if name not in tools_used:
                    tools_used.append(name)
            tool_results.append(result)
            messages.append(
                {"role": "tool", "content": json.dumps(result, default=str)}
            )

        if iteration == MAX_TOOL_ITERATIONS - 1:
            summaries = [
                result["summary"]
                for result in tool_results
                if isinstance(result.get("summary"), str)
            ]
            return {
                "answer": " ".join(summaries)
                if summaries
                else "I couldn't complete the answer within the tool-call limit.",
                "tools_used": tools_used,
            }

    return {
        "answer": "I couldn't complete the answer within the tool-call limit.",
        "tools_used": tools_used,
    }