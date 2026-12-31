#!/usr/bin/env bash
set -euo pipefail

mkdir -p deploy
git rev-parse HEAD > deploy/previous.txt
previous_commit="$(cat deploy/previous.txt)"

build_frontend() {
  (
    cd frontend || exit 1
    npm ci || exit 1
    npm run build
  )
}

restart_services() {
  sudo -n systemctl restart parking-backend parking-frontend parking-mcp
}

health_check() {
  local deadline=$((SECONDS + 30))
  while ((SECONDS < deadline)); do
    if curl -fs --max-time 1 http://127.0.0.1:8000/api/health 2>/dev/null | grep -q 'ok' &&
       curl -fs -o /dev/null --max-time 1 http://127.0.0.1:3000/login 2>/dev/null; then
      return 0
    fi
    sleep 1
  done
  return 1
}

if ! {
  git pull --ff-only origin main &&
  build_frontend &&
  restart_services &&
  health_check
}; then
  git checkout "$previous_commit"
  build_frontend
  restart_services
  echo 'ROLLED BACK'
  exit 1
fi
