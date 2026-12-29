# Nginx entry point

Nginx serves the Next.js dashboard at `/` (including `/reports` and `/chat`) and forwards `/api/*`, including `/api/ws/parking`, to FastAPI. `/api/chat` uses a 90-second read timeout; other API routes use 3600 seconds. Video is not proxied: LiveKit continues using TCP port 7880 and UDP ports 50000–50020.

## LiveKit signaling and access

`/livekit/` is public at the nginx layer on purpose because LiveKit checks its own access tokens and browser WebSockets cannot answer an HTTP login prompt. The dashboard and API remain behind the nginx login. Forward TCP port 7881 and UDP ports 50000–50020 on the router to the Jetson for media.

Run the idempotent setup script from the project root on the Jetson:

```bash
sudo bash infra/nginx/setup_nginx.sh [domain]
```

The domain defaults to `omnisight.pihof.com`. The script uses HTTPS when a certificate already exists at `/etc/letsencrypt/live/<domain>/`; otherwise it configures HTTP only. Forward router ports 80 and 443 to the Jetson for public access.

To add password protection, install the `apache2-utils` package if needed and create the password file:

```bash
sudo apt-get install -y apache2-utils
sudo htpasswd -c /etc/nginx/.htpasswd <user>
sudo bash infra/nginx/setup_nginx.sh [domain]
```

Renew certificates with `sudo certbot renew`, then reload nginx with `sudo systemctl reload nginx` if the renewal process does not do so automatically.

Read requests and errors with `sudo tail -f /var/log/nginx/access.log` and `sudo tail -f /var/log/nginx/error.log`. A `502 Bad Gateway` usually means the frontend on `127.0.0.1:3000` or backend on `127.0.0.1:8000` is down or unreachable.