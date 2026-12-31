"""Local stdio and remote HTTP MCP entry point for shared parking tools."""

from __future__ import annotations

import os
import secrets
import shlex
import sys
import time
from collections import deque
from pathlib import Path
from threading import Lock
from typing import Any, Awaitable, Callable

import uvicorn
from mcp.server.fastmcp import FastMCP
from mcp.server.transport_security import TransportSecuritySettings
from starlette.types import Receive, Scope, Send


BACKEND_DIR = Path(__file__).resolve().parents[1] / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def _load_backend_env() -> None:
    """Load only MCP and parking API settings from backend/.env if unset."""
    env_path = BACKEND_DIR / ".env"
    if not env_path.is_file():
        return

    allowed_keys = {"MCP_TOKEN", "MCP_PORT", "PARKING_API_URL"}
    for line in env_path.read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if stripped.startswith("export "):
            stripped = stripped[len("export ") :].lstrip()
        key, separator, raw_value = stripped.partition("=")
        key = key.strip()
        if not separator or key not in allowed_keys or key in os.environ:
            continue
        try:
            parsed = shlex.split(raw_value, comments=True, posix=True)
        except ValueError:
            continue
        os.environ[key] = parsed[0] if parsed else ""


_load_backend_env()

from app.chat.tools import (  # noqa: E402  # type: ignore[reportMissingImports]
    get_busiest_hours as _get_busiest_hours,
    get_history as _get_history,
    get_parking_status as _get_parking_status,
    get_slot as _get_slot,
    list_occupied_slots as _list_occupied_slots,
)


def _port_from_env() -> int:
    try:
        port = int(os.environ.get("MCP_PORT", "8100"))
    except ValueError as error:
        raise SystemExit("MCP_PORT must be an integer between 1 and 65535") from error
    if not 1 <= port <= 65535:
        raise SystemExit("MCP_PORT must be an integer between 1 and 65535")
    return port


mcp = FastMCP(
    "parking-monitoring",
    host="127.0.0.1",
    port=_port_from_env(),
    streamable_http_path="/mcp",
    transport_security=TransportSecuritySettings(
        enable_dns_rebinding_protection=True,
        allowed_hosts=["127.0.0.1:*", "localhost:*", "[::1]:*", "omnisight.pihof.com"],
        allowed_origins=["http://127.0.0.1:*", "http://localhost:*", "http://[::1]:*"],
    ),
)


@mcp.tool()
def get_parking_status() -> dict[str, Any]:
    """Get current parking totals and camera health."""
    return _get_parking_status()


@mcp.tool()
def get_slot(slot_id: str) -> dict[str, Any]:
    """Get one slot's status and timing information."""
    return _get_slot(slot_id)


@mcp.tool()
def list_occupied_slots() -> dict[str, Any]:
    """List IDs of currently occupied slots."""
    return _list_occupied_slots()


@mcp.tool()
def get_history(limit: int = 20) -> dict[str, Any]:
    """Get recent parking changes with event times in local time."""
    return _get_history(limit)


@mcp.tool()
def get_busiest_hours(days: int = 1) -> dict[str, Any]:
    """Count parking changes by local hour over recent days."""
    return _get_busiest_hours(days)


ASGIApp = Callable[[Scope, Receive, Send], Awaitable[None]]


class TokenAndRateLimitMiddleware:
    """Protect MCP requests and limit each client to 30 requests per minute."""

    def __init__(self, app: ASGIApp, token: str) -> None:
        self.app = app
        self.token = token
        self.requests: dict[str, deque[float]] = {}
        self.lock = Lock()

    @staticmethod
    def _headers(scope: Scope) -> dict[str, str]:
        return {
            key.decode("latin-1").lower(): value.decode("latin-1")
            for key, value in scope.get("headers", [])
        }

    @staticmethod
    def _client_ip(scope: Scope, headers: dict[str, str]) -> str:
        forwarded_for = headers.get("x-forwarded-for", "")
        if forwarded_for:
            # Nginx appends the connected client's address at the end.
            client_ip = forwarded_for.rsplit(",", 1)[-1].strip()
            if client_ip:
                return client_ip
        client = scope.get("client")
        return str(client[0]) if client else "unknown"

    def _allowed_request(self, client_ip: str) -> bool:
        now = time.monotonic()
        cutoff = now - 60.0
        with self.lock:
            requests = self.requests.setdefault(client_ip, deque())
            while requests and requests[0] <= cutoff:
                requests.popleft()
            if len(requests) >= 30:
                return False
            requests.append(now)
            return True

    def _token_matches(self, candidate: str) -> bool:
        return bool(candidate) and secrets.compare_digest(
            candidate.encode("utf-8"),
            self.token.encode("utf-8"),
        )

    @staticmethod
    async def _reject(send: Send, status: int, message: str) -> None:
        body = message.encode("utf-8")
        await send(
            {
                "type": "http.response.start",
                "status": status,
                "headers": [
                    (b"content-type", b"text/plain; charset=utf-8"),
                    (b"content-length", str(len(body)).encode("ascii")),
                    (b"cache-control", b"no-store"),
                ],
            }
        )
        await send({"type": "http.response.body", "body": body})

    async def __call__(
        self,
        scope: Scope,
        receive: Receive,
        send: Send,
    ) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = self._headers(scope)
        client_ip = self._client_ip(scope, headers)
        if not self._allowed_request(client_ip):
            await self._reject(send, 429, "Too many requests")
            return

        path = str(scope.get("path", ""))
        path_parts = [part for part in path.split("/") if part]
        path_token = ""
        if len(path_parts) == 2 and path_parts[0] == "mcp":
            path_token = path_parts[1]
            scope = dict(scope)
            scope["path"] = "/mcp"
            scope["raw_path"] = b"/mcp"
        elif path in {"/mcp", "/mcp/"}:
            scope = dict(scope)
            scope["path"] = "/mcp"
            scope["raw_path"] = b"/mcp"

        authorization = headers.get("authorization", "")
        scheme, separator, bearer_token = authorization.partition(" ")
        header_token = bearer_token.strip() if separator and scheme.lower() == "bearer" else ""
        if not (self._token_matches(header_token) or self._token_matches(path_token)):
            await self._reject(send, 401, "Unauthorized")
            return

        await self.app(scope, receive, send)


def main() -> None:
    token = os.environ.get("MCP_TOKEN", "")
    if not token:
        raise SystemExit(
            "MCP_TOKEN is empty. Set it in backend/.env before starting the MCP server."
        )

    if "--stdio" in sys.argv[1:]:
        mcp.run(transport="stdio")
        return

    protected_app = TokenAndRateLimitMiddleware(mcp.streamable_http_app(), token)
    uvicorn.run(
        protected_app,
        host="127.0.0.1",
        port=mcp.settings.port,
        log_level="warning",
        access_log=False,
    )


if __name__ == "__main__":
    main()
