# Parking Monitoring MCP Server

This read-only MCP server exposes parking status and history from the existing
backend over stdio. It uses GET requests only.

## Windows setup

From the repository root, create a virtual environment and install the server's
dependencies:

```powershell
py -3.11 -m venv mcp_server\.venv
mcp_server\.venv\Scripts\python.exe -m pip install -r mcp_server\requirements.txt
```

Python 3.10 also works (including on Jetson):

```powershell
py -3.10 -m venv mcp_server\.venv
mcp_server\.venv\Scripts\python.exe -m pip install -r mcp_server\requirements.txt
```

Set `PARKING_API_URL` if the backend is not at the default
`http://192.168.100.110:8000`:

```powershell
$env:PARKING_API_URL = "http://192.168.100.110:8000"
mcp_server\.venv\Scripts\python.exe mcp_server\parking_mcp.py
```

The server waits for an MCP client on stdin/stdout. For a quick test with the
MCP Inspector, run this from the repository root:

```powershell
npx @modelcontextprotocol/inspector mcp_server\.venv\Scripts\python.exe mcp_server\parking_mcp.py
```

## Claude Desktop

Add a `parking-monitoring` entry to Claude Desktop's `claude_desktop_config.json`.
Replace the example root with the absolute path to this repository. Use escaped
backslashes in JSON paths:

```json
{
  "mcpServers": {
    "parking-monitoring": {
      "command": "C:\\path\\to\\parking-monitoring\\mcp_server\\.venv\\Scripts\\python.exe",
      "args": [
        "C:\\path\\to\\parking-monitoring\\mcp_server\\parking_mcp.py"
      ],
      "env": {
        "PARKING_API_URL": "http://192.168.100.110:8000"
      }
    }
  }
}
```

Restart Claude Desktop after saving the configuration. Available tools are
`get_parking_status`, `get_slot`, `list_occupied_slots`, `get_history`, and
`get_busiest_hours`.
