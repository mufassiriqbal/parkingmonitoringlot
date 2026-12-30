# Parking Monitoring

A real-time parking-lot monitoring project for Ubuntu 22.04 on NVIDIA Jetson. The backend reads the local MediaMTX RTSP relay, runs vehicle detection and slot occupancy tracking, and exposes status, history, chat, and video services. A Next.js dashboard displays the live state and reports.

## Components

- **Backend:** FastAPI on port `8000`; parking API, WebSocket updates, chat assistant, and LiveKit viewer-token endpoint.
- **Frontend:** Next.js dashboard on port `3000`; dashboard, `/reports`, and `/chat` routes.
- **Supporting services:** Redis, LiveKit, Ingress, and MediaMTX are described in `infra/docker-compose.yml`.
- **Nginx:** Public HTTP(S) entry point. `/api/` and `/mcp/` are routed to their services; `/livekit/` proxies signaling, while LiveKit media uses its own TCP/UDP ports.
- **Remote MCP:** Read-only parking tools for Claude. The same tool implementations are used by the internal chat assistant. See `mcp_server/README.md`.

## Requirements

- Ubuntu 22.04 on Jetson
- Python 3.10
- Node.js/npm compatible with the frontend package
- Docker Engine with Docker Compose for the supporting services
- A locally configured `backend/.env`; never commit it or share its secrets

## Configure the backend

Create `backend/.env` from the local example, then fill in the required values for your installation. Keep camera addresses, API keys, tokens, and passwords out of Git.

```bash
cp backend/.env.example backend/.env
```

The backend requires `RTSP_URL`, `CAMERA_ID`, `MODEL_PATH`, `DEVICE`, `CONF_THRESHOLD`, `IMG_SIZE`, `INFERENCE_EVERY_N_FRAMES` and `LIVEKIT_API_SECRET`. Optional settings include `MONGO_URI`, `MONGO_DB`, `LIVEKIT_URL`, `LIVEKIT_PUBLIC_URL`, `MCP_TOKEN`, and `MCP_PORT`.


Set the same `ADMIN_EMAIL` and `AUTH_SECRET` in `backend/.env` and `frontend/.env.local` to enable slot editing. Choose a verified Google identity or a password account you have verified belongs to the administrator. Restart both services after changing the setting. Slot mutations are unavailable when `ADMIN_EMAIL` is unset.

For remote Claude access, set `MCP_TOKEN` in `backend/.env`. The token protects the MCP endpoint; anyone who has the complete connector URL can read parking data. See the MCP guide for setup and rotation instructions.

## Run the services

Install backend dependencies in the Python 3.10 environment used for the backend:

```bash
python3.10 -m pip install -r requirements.txt
```

Start the supporting services from `infra/` after creating its local `.env` with the required deployment values:

```bash
cd infra
docker compose up -d
```

Start FastAPI from the backend directory:

```bash
cd backend
python3.10 -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Install and start the frontend from another terminal:

```bash
cd frontend
npm ci
npm run dev
```

For same-origin access through nginx, leave `NEXT_PUBLIC_API_URL` empty in `frontend/.env.local` and restart/rebuild Next.js after changing it. For local development without nginx, it can point to `http://localhost:8000`.

## Public nginx entry point

Configure DNS and router forwarding for ports 80 and 443 to the Jetson, then run:

```bash
sudo bash infra/nginx/setup_nginx.sh omnisight.pihof.com
```

The dashboard and its `/reports` and `/chat` routes use the Next.js frontend; `/api/*` goes to FastAPI. The `/mcp/` endpoint is token-protected by the MCP server. `/livekit/` proxies signaling through nginx; forward TCP 7881 and UDP 50000–50020 to the Jetson for media. Video is not sent through nginx.

See `infra/nginx/README.md` for nginx login, certificate, and log instructions. See `mcp_server/README.md` for the Claude connector setup.

## Development checks

```bash
cd frontend
npm run typecheck
npm run build
```

Backend utility scripts and tests are under `backend/scripts/`.
