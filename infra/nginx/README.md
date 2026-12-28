# nginx reverse proxy

nginx listens on port 80. `/api/` (including `/api/ws/parking`) goes to FastAPI on `127.0.0.1:8000`; all other paths go to the Next.js dashboard on `127.0.0.1:3000`.

Install and activate it from the project root with `sudo ./infra/nginx/setup_nginx.sh`. The script installs nginx if needed, validates the configuration, then reloads and enables the service.

Check the API with `curl -s http://localhost/api/health`. nginx access requests are recorded in `/var/log/nginx/access.log`.

A `502 Bad Gateway` means nginx could not reach the service behind that route; check that FastAPI or Next.js is running on its expected port. Video is not proxied: the browser connects directly to LiveKit on port 7880 and UDP ports 50000–50020 because real-time media should avoid nginx's HTTP proxy path.