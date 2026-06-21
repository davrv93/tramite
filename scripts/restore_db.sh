#!/usr/bin/env bash
set -euo pipefail
BACKUP=${1:-}
APP_DIR=${APP_DIR:-/home/ubuntu/apps/lamb-tramites}
if [ -z "$BACKUP" ] || [ ! -f "$BACKUP" ]; then echo "Uso: bash scripts/restore_db.sh /ruta/backup.sqlite"; exit 1; fi
cd "$APP_DIR"
docker compose stop backend
CID=$(docker compose ps -aq backend | head -1)
if [ -z "$CID" ]; then docker compose create backend >/dev/null; CID=$(docker compose ps -aq backend | head -1); fi
docker cp "$BACKUP" "$CID:/data/lamb_tramites.sqlite"
docker compose up -d backend
echo "DB restaurada desde $BACKUP"
