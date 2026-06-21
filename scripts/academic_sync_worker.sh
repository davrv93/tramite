#!/usr/bin/env bash
set -euo pipefail

APP_DIR=${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}
cd "$APP_DIR"

if [ -f .env ]; then
  set -a
  . ./.env
  set +a
fi

API_PORT=${API_PORT:-39581}
SECRET_SYSTEM_KEY=${SECRET_SYSTEM_KEY:-LAMB-2026-CONTROL}
LIMIT=${LIMIT:-20}

curl -fsS -X POST "http://127.0.0.1:${API_PORT}/api/academic-sync/dispatch-pending?limit=${LIMIT}" \
  -H "Content-Type: application/json" \
  -H "X-Secret-System-Key: ${SECRET_SYSTEM_KEY}" \
  -d "{\"limit\":${LIMIT}}"
echo
