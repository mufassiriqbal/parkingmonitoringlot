# Jetson deployment
Set the repository Actions variable `DEPLOY_DIR` to the absolute path of the persistent Jetson checkout.
Install a Linux ARM64 runner from GitHub Settings → Actions → Runners and give it the `jetson` label.
The workflow checks out `main`, then runs `deploy.sh` in `DEPLOY_DIR` so the previous deployed commit can be recorded.
The script pulls `main`, builds the frontend, restarts `parking-backend` and `parking-frontend`, and checks both services.
The runner user needs passwordless sudo for exactly `systemctl restart parking-backend parking-frontend`.
Configure that command with `sudo visudo -f /etc/sudoers.d/parking-deploy` and the local `systemctl` path.
On deployment failure the script checks out `deploy/previous.txt`, rebuilds, and restarts the services.
To roll back manually, run `git checkout "$(cat deploy/previous.txt)"` in `DEPLOY_DIR`, then `cd frontend && npm ci && npm run build`.
Finish the manual rollback with `sudo -n systemctl restart parking-backend parking-frontend`.
