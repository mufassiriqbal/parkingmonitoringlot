# Jetson deployment
Set the repository Actions variable `DEPLOY_DIR` to the absolute path of the persistent Jetson checkout.
Install a Linux ARM64 runner from GitHub Settings → Actions → Runners and give it the `jetson` label.
The workflow checks out `main`, then runs `deploy.sh` in `DEPLOY_DIR` so the previous deployed commit can be recorded.
The script pulls `main`, builds the frontend, restarts `parking-backend`, `parking-frontend`, and `parking-mcp`, and checks backend and frontend health.
The runner user needs passwordless sudo for exactly `systemctl restart parking-backend parking-frontend parking-mcp`.
Configure that command with `sudo visudo -f /etc/sudoers.d/parking-deploy` and the local `systemctl` path.
On deployment failure the script checks out `deploy/previous.txt`, rebuilds, and restarts the services.
To roll back manually, run `git checkout "$(cat deploy/previous.txt)"` in `DEPLOY_DIR`, then `cd frontend && npm ci && npm run build`.
Finish the manual rollback with `sudo -n systemctl restart parking-backend parking-frontend parking-mcp`.

## MCP service
`parking_mcp.py` reads `MCP_TOKEN` and `MCP_PORT` from `backend/.env` itself, so the unit needs no secret or port argument.
Install the reference unit with `sudo cp deploy/parking-mcp.service /etc/systemd/system/parking-mcp.service`, then run `sudo systemctl daemon-reload` and `sudo systemctl enable --now parking-mcp`.
Check it with `systemctl status parking-mcp` and `curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:8100/mcp/`. Without a token, the HTTP check should return `401`.
