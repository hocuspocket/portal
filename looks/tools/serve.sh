#!/usr/bin/env bash
set -euo pipefail
looks_dir="$(cd "$(dirname "$0")/.." && pwd)"
port="${1:-8137}"
lan_ip="$(hostname -I | awk '{print $1}')"
printf 'This machine: http://localhost:%s/\n' "$port"
printf 'LAN: http://%s:%s/\n' "${lan_ip:-127.0.0.1}" "$port"
exec python3 -m http.server "$port" --bind 0.0.0.0 --directory "$looks_dir"
