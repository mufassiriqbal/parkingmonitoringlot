"""Ollama-backed chat orchestration with parking tools and general answers."""

from __future__ import annotations

import json
import re
from collections.abc import Iterator
from typing import Any

import ollama

from app.chat.tools import (
    TOOL_SCHEMAS,
    get_busiest_hours,
    get_history,
    get_live_lot_snapshot,
    get_parking_status,
    get_slot,
    list_occupied_slots,
)
from app.core.config import get_settings


SYSTEM_PROMPT = (
    "You are the OmniSight assistant. Use the current session history for "
    "general chat continuity. For current or past parking lot state "
    "questions, prefer fresh live lot state or tool outputs over older "
    "turns. If slot data is stale or unavailable, state that explicitly. "
    "Answer general questions directly, accurately, and helpfully. For "
    "questions about current or past parking lot state, use the provided "
    "tools and only state numbers the tools return. Keep parking answers "
    "long and detailed. Never count or list parking items yourself. Quote "
    "numbers and lists exactly as the tools return them."
)
GENERAL_SYSTEM_PROMPT = (
    "You are the OmniSight assistant. Answer the user's question directly, "
    "accurately, and helpfully without using parking lot tools."
)
_CONNECTION_ERROR = (
    "Could not connect to Ollama or load the model. Start it with "
    "'ollama serve' or download the configured model with "
    "'ollama pull <model>'."
)
MAX_TOOL_ITERATIONS = 6
MAX_CONTEXT_CHARS = 12000
_TOOL_FUNCTIONS = {
    "get_parking_status": get_parking_status,
    "get_slot": get_slot,
    "list_occupied_slots": list_occupied_slots,
    "get_history": get_history,
    "get_busiest_hours": get_busiest_hours,
}
_NUMBER_PATTERN = re.compile(r"(?<![A-Za-z])\d[\d,]*(?:\.\d+)?")


def _trim_messages(
    messages: list[dict[str, Any]],
    max_chars: int = MAX_CONTEXT_CHARS,
) -> list[dict[str, Any]]:
    total = sum(len(str(message.get("content", ""))) for message in messages)
    if total <= max_chars:
        return messages
    trimmed = list(messages)
    while total > max_chars and len(trimmed) > 1:
        index = next(
            (i for i, message in enumerate(trimmed) if message.get("role") != "system"),
            None,
        )
        if index is None:
            break
        removed = trimmed.pop(index)
        total -= len(str(removed.get("content", "")))
    return trimmed


def _build_context_messages(
    scope: str,
    messages: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    if scope == "general":
        system_content = GENERAL_SYSTEM_PROMPT
    else:
        system_content = SYSTEM_PROMPT
        snapshot = get_live_lot_snapshot()
        if isinstance(snapshot, dict) and "error" not in snapshot:
            system_content = system_content + "\n\nLive lot snapshot: " + json.dumps(
                snapshot,
                ensure_ascii=False,
                sort_keys=True,
            )
        else:
            system_content = system_content + "\n\nLive lot snapshot: unavailable."
    result: list[dict[str, Any]] = [{"role": "system", "content": system_content}]
    result.extend(messages)
    return _trim_messages(result)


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


def _normalize_mode(mode: str | None) -> str:
    return "general" if mode == "general" else "lot+general"


def _ollama_kwargs(
    messages: list[Any],
    settings: Any,
    tools: Any = None,
    stream: bool = False,
) -> dict[str, Any]:
    kwargs: dict[str, Any] = {
        "model": settings.CHAT_MODEL,
        "messages": messages,
        "stream": stream,
    }
    if tools is not None:
        kwargs["tools"] = tools
    return kwargs


def _finalize_tool_answer(
    answer: str,
    tool_results: list[dict[str, Any]],
) -> str:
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
        return "I couldn't form an answer using only the returned parking data."
    return answer


def _tool_summaries(tool_results: list[dict[str, Any]]) -> list[str]:
    return [
        result["summary"]
        for result in tool_results
        if isinstance(result.get("summary"), str)
    ]


def ask(question: str, mode: str = "lot+general") -> dict[str, Any]:
    """Answer one question with parking tools when relevant or free-form otherwise."""
    settings = get_settings()
    scope = _normalize_mode(mode)

    if scope == "general":
        messages: list[Any] = [
            {"role": "system", "content": GENERAL_SYSTEM_PROMPT},
            {"role": "user", "content": question},
        ]
        try:
            response = ollama.chat(**_ollama_kwargs(messages, settings))
        except Exception:
            return {"answer": _CONNECTION_ERROR, "tools_used": []}
        message = _field(response, "message", {})
        content = _field(message, "content", "")
        return {
            "answer": content if isinstance(content, str) else "",
            "tools_used": [],
        }

    intent = _question_intent(question)
    if intent == "get_parking_status":
        return _direct_tool_answer(intent, get_parking_status)
    if intent == "list_occupied_slots":
        return _direct_tool_answer(intent, list_occupied_slots)
    if intent == "get_busiest_hours":
        return _direct_tool_answer(intent, get_busiest_hours)

    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": question},
    ]
    tools_used: list[str] = []
    tool_results: list[dict[str, Any]] = []

    for iteration in range(MAX_TOOL_ITERATIONS):
        try:
            response = ollama.chat(**_ollama_kwargs(messages, settings, TOOL_SCHEMAS))
        except Exception:
            return {"answer": _CONNECTION_ERROR, "tools_used": tools_used}

        message = _field(response, "message", {})
        content = _field(message, "content", "")
        calls = _field(message, "tool_calls", None) or []
        if not calls:
            answer = content if isinstance(content, str) else ""
            if tools_used:
                answer = _finalize_tool_answer(answer, tool_results)
            return {
                "answer": answer or "I couldn't generate a response.",
                "tools_used": tools_used,
            }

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
            summaries = _tool_summaries(tool_results)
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


def _stream_turn(
    messages: list[Any],
    settings: Any,
    tools: Any = None,
    calls_out: list[Any] | None = None,
) -> Iterator[str]:
    try:
        response = ollama.chat(**_ollama_kwargs(messages, settings, tools, True))
        for chunk in response:
            message = _field(chunk, "message", {})
            calls = _field(message, "tool_calls", None) or []
            if calls_out is not None and calls:
                calls_out.extend(calls)
            content = _field(message, "content", "")
            if isinstance(content, str) and content:
                yield content
    except Exception:
        raise RuntimeError(_CONNECTION_ERROR) from None


def ask_stream(
    question: str,
    mode: str = "lot+general",
    messages: list[dict[str, Any]] | None = None,
) -> Iterator[dict[str, Any]]:
    """Stream answer deltas followed by a final done event."""
    settings = get_settings()
    scope = _normalize_mode(mode)
    model = settings.CHAT_MODEL

    if messages is not None:
        base_messages = _build_context_messages(scope, messages)
    else:
        base_messages = None

    if scope == "general":
        if base_messages is not None:
            messages: list[Any] = base_messages
        else:
            messages = [
                {"role": "system", "content": GENERAL_SYSTEM_PROMPT},
                {"role": "user", "content": question},
            ]
        parts: list[str] = []
        try:
            for piece in _stream_turn(messages, settings):
                parts.append(piece)
                yield {"type": "delta", "content": piece}
        except RuntimeError as exc:
            text = str(exc)
            parts.append(text)
            yield {"type": "delta", "content": text}
        yield {
            "type": "done",
            "answer": "".join(parts),
            "tools_used": [],
            "model": model,
        }
        return

    intent = _question_intent(question)
    if intent is not None:
        result = _direct_tool_answer(intent, _TOOL_FUNCTIONS[intent])
        answer = result["answer"]
        yield {"type": "delta", "content": answer}
        yield {
            "type": "done",
            "answer": answer,
            "tools_used": result["tools_used"],
            "model": model,
        }
        return

    if base_messages is not None:
        messages = base_messages
    else:
        messages = [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": question},
        ]
    tools_used: list[str] = []
    tool_results: list[dict[str, Any]] = []

    for iteration in range(MAX_TOOL_ITERATIONS):
        calls: list[Any] = []
        parts: list[str] = []
        try:
            for piece in _stream_turn(messages, settings, TOOL_SCHEMAS, calls):
                parts.append(piece)
                if calls:
                    continue
                if tools_used and _tool_summaries(tool_results):
                    # Once the final turn starts, the tool summary determines the answer.
                    answer = _finalize_tool_answer("", tool_results)
                    yield {"type": "delta", "content": answer}
                    yield {"type": "done", "answer": answer, "tools_used": tools_used, "model": model}
                    return
                if not tools_used:
                    yield {"type": "delta", "content": piece}
        except RuntimeError as exc:
            text = str(exc)
            yield {"type": "delta", "content": text}
            yield {
                "type": "done",
                "answer": text,
                "tools_used": tools_used,
                "model": model,
            }
            return

        if not calls:
            answer = "".join(parts)
            if tools_used:
                answer = _finalize_tool_answer(answer, tool_results)
                yield {"type": "delta", "content": answer}
            yield {
                "type": "done",
                "answer": answer,
                "tools_used": tools_used,
                "model": model,
            }
            return

        messages.append({"role": "assistant", "content": "".join(parts), "tool_calls": calls})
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
            summaries = _tool_summaries(tool_results)
            answer = (
                " ".join(summaries)
                if summaries
                else "I couldn't complete the answer within the tool-call limit."
            )
            yield {"type": "delta", "content": answer}
            yield {
                "type": "done",
                "answer": answer,
                "tools_used": tools_used,
                "model": model,
            }
            return

    answer = "I couldn't complete the answer within the tool-call limit."
    yield {"type": "delta", "content": answer}
    yield {
        "type": "done",
        "answer": answer,
        "tools_used": tools_used,
        "model": model,
    }
