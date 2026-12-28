#!/usr/bin/env bash
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
    echo "Run this script with sudo: sudo $0" >&2
    exit 1
fi

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
source_config="${script_dir}/parking.conf"

if ! command -v nginx >/dev/null 2>&1; then
    apt-get update
    apt-get install -y nginx
fi

install -D -m 0644 "${source_config}" /etc/nginx/sites-available/parking

if [[ -e /etc/nginx/sites-enabled/default || -L /etc/nginx/sites-enabled/default ]]; then
    rm /etc/nginx/sites-enabled/default
    echo "Removed /etc/nginx/sites-enabled/default"
fi

ln -sfn /etc/nginx/sites-available/parking /etc/nginx/sites-enabled/parking

if ! nginx -t; then
    echo "nginx configuration test failed; nginx was not reloaded." >&2
    exit 1
fi

systemctl reload nginx
systemctl enable nginx

echo "Open http://<host>/ (for this machine: http://localhost/)"
echo "Check the backend through nginx: curl -s http://localhost/api/health"