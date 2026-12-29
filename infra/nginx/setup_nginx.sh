#!/usr/bin/env bash
set -euo pipefail

DEFAULT_DOMAIN="omnisight.pihof.com"
DOMAIN="${1:-$DEFAULT_DOMAIN}"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
PROJECT_ROOT="$(cd -- "$SCRIPT_DIR/../.." && pwd -P)"

if [[ "${EUID}" -ne 0 ]]; then
    echo "Error: run this script as root, for example: sudo bash infra/nginx/setup_nginx.sh [domain]" >&2
    exit 1
fi

if [[ ! -f "$SCRIPT_DIR/parking.conf.template" || ! -f "$SCRIPT_DIR/parking-locations.conf" || ! -f "$PROJECT_ROOT/backend/app/main.py" || ! -d "$PROJECT_ROOT/frontend" ]]; then
    echo "Error: setup_nginx.sh must be run from this project's infra/nginx directory." >&2
    exit 1
fi

if [[ ! "$DOMAIN" =~ ^[A-Za-z0-9.-]+$ ]]; then
    echo "Error: domain may contain only letters, numbers, dots, and hyphens." >&2
    exit 1
fi

if ! command -v nginx >/dev/null 2>&1; then
    apt-get update
    DEBIAN_FRONTEND=noninteractive apt-get install -y nginx
fi

TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_DIR="/root/nginx-backup/etc-nginx-${TIMESTAMP}"
mkdir -p "$BACKUP_DIR"
cp -a /etc/nginx/. "$BACKUP_DIR/"

SITES_AVAILABLE="/etc/nginx/sites-available"
SITES_ENABLED="/etc/nginx/sites-enabled"
SNIPPETS_DIR="/etc/nginx/snippets"
PARKING_SITE="$SITES_AVAILABLE/parking"
PARKING_LINK="$SITES_ENABLED/parking"
CERT_DIR="/etc/letsencrypt/live/$DOMAIN"

mkdir -p "$SITES_AVAILABLE" "$SITES_ENABLED" "$SNIPPETS_DIR" "$BACKUP_DIR/disabled-sites"

restore_nginx_sites() {
    if [[ -d "$BACKUP_DIR/sites-available" ]]; then
        rm -rf "$SITES_AVAILABLE"
        cp -a "$BACKUP_DIR/sites-available" "$SITES_AVAILABLE"
    else
        rm -rf "$SITES_AVAILABLE"
    fi

    if [[ -d "$BACKUP_DIR/sites-enabled" ]]; then
        rm -rf "$SITES_ENABLED"
        cp -a "$BACKUP_DIR/sites-enabled" "$SITES_ENABLED"
    else
        rm -rf "$SITES_ENABLED"
    fi

    if [[ -f "$BACKUP_DIR/snippets/parking-locations.conf" ]]; then
        cp -a "$BACKUP_DIR/snippets/parking-locations.conf" "$SNIPPETS_DIR/parking-locations.conf"
    else
        rm -f "$SNIPPETS_DIR/parking-locations.conf"
    fi
}

cp "$SCRIPT_DIR/parking-locations.conf" "$SNIPPETS_DIR/parking-locations.conf"

while IFS= read -r -d '' enabled_site; do
    site_name="$(basename -- "$enabled_site")"
    if [[ "$site_name" == "parking" ]]; then
        continue
    fi

    if [[ -L "$enabled_site" ]]; then
        target="$(readlink -f -- "$enabled_site" || true)"
        if [[ -n "$target" && -f "$target" ]]; then
            case "$target" in
                "$SITES_AVAILABLE"/*)
                    mv -- "$target" "$BACKUP_DIR/disabled-sites/$site_name"
                    ;;
                *)
                    cp -a -- "$target" "$BACKUP_DIR/disabled-sites/$site_name"
                    ;;
            esac
        fi
        rm -f -- "$enabled_site"
    else
        mv -- "$enabled_site" "$BACKUP_DIR/disabled-sites/$site_name"
    fi

    printf 'Disabled nginx site: %s\n' "$site_name"
done < <(find "$SITES_ENABLED" -mindepth 1 -maxdepth 1 -print0)

if [[ -f "$CERT_DIR/fullchain.pem" ]]; then
    RENDERED_CONFIG="$(sed "s/__DOMAIN__/$DOMAIN/g" "$SCRIPT_DIR/parking.conf.template")"
    if [[ ! -f /etc/letsencrypt/options-ssl-nginx.conf ]]; then
        RENDERED_CONFIG="$(printf '%s\n' "$RENDERED_CONFIG" | awk '!/include \/etc\/letsencrypt\/options-ssl-nginx\.conf;/')"
    fi
else
    RENDERED_CONFIG="$(awk '
        /^# HTTPS server:/ { exit }
        /if \(\$host = __DOMAIN__\).*return 301/ { next }
        { print }
    ' "$SCRIPT_DIR/parking.conf.template" | sed "s/__DOMAIN__/$DOMAIN/g")"
    echo "No certificate found; HTTP only."
fi

if [[ -f /etc/nginx/.htpasswd ]]; then
    AUTH_DIRECTIVES=$'    auth_basic "Parking";\n    auth_basic_user_file /etc/nginx/.htpasswd;'
    RENDERED_CONFIG="$(printf '%s\n' "$RENDERED_CONFIG" | awk -v auth="$AUTH_DIRECTIVES" '
        { print }
        /^[[:space:]]*server_name / { print auth }
    ')"
else
    echo "Warning: the site is open to anyone who finds the domain. Add login protection with: sudo htpasswd -c /etc/nginx/.htpasswd <user>"
fi

TEMP_SITE="$(mktemp "$SITES_AVAILABLE/.parking.XXXXXX")"
printf '%s\n' "$RENDERED_CONFIG" > "$TEMP_SITE"
chmod 0644 "$TEMP_SITE"
mv -f -- "$TEMP_SITE" "$PARKING_SITE"
ln -sfn "$PARKING_SITE" "$PARKING_LINK"

if ! nginx -t; then
    echo "Error: nginx configuration test failed; restoring the previous enabled and available sites. Nginx was not reloaded." >&2
    restore_nginx_sites
    exit 1
fi

systemctl enable --now nginx
systemctl reload nginx
echo "LiveKit public signaling URL: wss://$DOMAIN/livekit"
printf 'Check LiveKit signaling (401 means the path is still protected): curl -sk -o /dev/null -w "%%{http_code}\\n" "https://%s/livekit/"\n' "$DOMAIN"

ENV_FILE="$PROJECT_ROOT/frontend/.env.local"
if [[ -f "$ENV_FILE" ]]; then
    API_LINE="$(grep -m 1 -E '^[[:space:]]*NEXT_PUBLIC_API_URL[[:space:]]*=' "$ENV_FILE" || true)"
    API_URL="${API_LINE#*=}"
    API_URL="${API_URL#"${API_URL%%[![:space:]]*}"}"
    API_URL="${API_URL%"${API_URL##*[![:space:]]}"}"
    if [[ "$API_URL" == \"*\" || "$API_URL" == \'*\' ]]; then
        API_URL="${API_URL:1:${#API_URL}-2}"
    fi
    if [[ -n "$API_URL" ]]; then
        echo "Warning: frontend/.env.local sets NEXT_PUBLIC_API_URL='$API_URL'. Visitors on the domain will call that address directly; leave it empty for same-origin use."
    fi
fi

if [[ -f "$CERT_DIR/fullchain.pem" ]]; then
    CURL_ARGS=(-sS --max-time 10 -L --resolve "$DOMAIN:443:127.0.0.1" -H "Host: $DOMAIN")
else
    CURL_ARGS=(-sS --max-time 10 -H "Host: $DOMAIN")
fi

if RESPONSE="$(curl "${CURL_ARGS[@]}" "http://127.0.0.1/api/health" 2>/dev/null)" && [[ "$(printf '%s' "$RESPONSE" | tr -d '[:space:]')" == '{"status":"ok"}' ]]; then
    echo "PASS: nginx API health check returned {\"status\":\"ok\"}."
else
    echo "FAIL: nginx API health check did not return {\"status\":\"ok\"}. Warning: the backend on 127.0.0.1:8000 may be down."
fi

if [[ -f "$CERT_DIR/fullchain.pem" ]]; then
    echo "Open https://$DOMAIN/ (also /reports and /chat)."
else
    echo "Open http://$DOMAIN/ (also /reports and /chat). Configure a certificate before using HTTPS."
fi
echo "Next steps: forward router ports 80 and 443 to this Jetson; keep LiveKit video on ports 7880 and UDP 50000-50020."
echo "Backup: $BACKUP_DIR"
printf 'MCP custom connector URL form (replace the placeholder locally): https://%s/mcp/<MCP_TOKEN>\n' "$DOMAIN"