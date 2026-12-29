# Parking Monitoring MCP Server

This read-only MCP server exposes five parking tools. The in-app assistant and
the MCP server import the same implementations from `backend/app/chat/tools.py`.
Those functions use GET requests to the local parking API, defaulting to
`http://127.0.0.1:8000`, with a five-second timeout.

## Jetson setup and startup

Use Python 3.10 from the repository root to install the MCP server dependencies:

```bash
python3.10 -m venv mcp_server/.venv
mcp_server/.venv/bin/pip install -r mcp_server/requirements.txt
```

Put the real `MCP_TOKEN` value only in `backend/.env`; do not commit it or put it
in a shared document. `MCP_PORT` is optional and defaults to `8100`.
`PARKING_API_URL` is also optional and defaults to `http://127.0.0.1:8000`.
The server reads these settings from the process environment or from those
specific keys in `backend/.env`. It refuses to start if `MCP_TOKEN` is empty.

Start the backend on port 8000, then start the MCP server from the repository
root:

```bash
mcp_server/.venv/bin/python mcp_server/parking_mcp.py
```

It serves Streamable HTTP on `127.0.0.1:8100/mcp`. Requests require a bearer
token or the token as the last URL path segment. The server allows at most 30
requests per minute per client IP. Nginx exposes it at
`https://DOMAIN/mcp/<MCP_TOKEN>`; run the nginx setup script to install the
updated snippet.

## Claude custom connector

In Claude, open **Settings**, then **Connectors**, then **Add custom connector**.
Paste `https://DOMAIN/mcp/<MCP_TOKEN>` as the connector URL, replacing the
placeholder with the token locally. The token is intentionally not shown by the
setup script.

Anyone with the complete URL can read the parking data. Keep the token secret;
rotate it in `backend/.env` and restart the MCP server if the URL is shared.
The MCP tools are read-only and use only parking status and history GET routes.

## Optional Claude Desktop stdio configuration (Windows)

The same script also supports a local stdio process with `--stdio`. This example
assumes the repository and `backend/.env` are available on the Windows machine;
set `PARKING_API_URL` to an API address reachable from that machine. Replace the
paths with the local repository paths and keep the token only in `backend/.env`:

```json
{
  "mcpServers": {
    "parking-monitoring": {
      "command": "C:\\path\\to\\parkingmonitoringlot\\mcp_server\\.venv\\Scripts\\python.exe",
      "args": [
        "C:\\path\\to\\parkingmonitoringlot\\mcp_server\\parking_mcp.py",
        "--stdio"
      ],
      "env": {
        "PARKING_API_URL": "http://127.0.0.1:8000"
      }
    }
  }
}
```

Restart Claude Desktop after saving the configuration. Available tools are
`get_parking_status`, `get_slot`, `list_occupied_slots`, `get_history`, and
`get_busiest_hours`.
