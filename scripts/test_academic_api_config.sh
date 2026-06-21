#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> Health same-origin"
curl -fsS http://localhost:${APP_COMPAT_PORT:-39580}/api/health && echo

echo "==> Provider config"
curl -fsS http://localhost:${APP_COMPAT_PORT:-39580}/api/auth/provider-config && echo

echo "==> Variables backend relevantes"
docker compose exec backend env | grep -E 'AUTH_MODE|OAUTH2_|ACADEMIC_API_|ACADEMIC_SYNC' | sed 's/\(SECRET\|TOKEN\)=.*/\1=***masked***/'
