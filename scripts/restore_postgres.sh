#!/usr/bin/env bash
set -euo pipefail
if [ $# -lt 1 ]; then
  echo "Uso: bash scripts/restore_postgres.sh /ruta/backup.dump"
  exit 1
fi
APP_DIR=${APP_DIR:-/home/ubuntu/apps/lamb-tramites}
cd "$APP_DIR"
PG_DB=${POSTGRES_DB:-lamb_tramites}
PG_USER=${POSTGRES_USER:-lamb_user}
BACKUP="$1"
if [ ! -f "$BACKUP" ]; then echo "No existe: $BACKUP"; exit 1; fi
cat "$BACKUP" | docker compose exec -T postgres pg_restore -U "$PG_USER" -d "$PG_DB" --clean --if-exists --no-owner
echo "Restore PostgreSQL completado desde $BACKUP"
