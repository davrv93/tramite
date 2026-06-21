#!/usr/bin/env bash
set -euo pipefail
APP_DIR=${APP_DIR:-/home/ubuntu/apps/lamb-tramites}
OUT_DIR=${OUT_DIR:-$APP_DIR/backups}
TS=$(date +%Y%m%d_%H%M%S)
mkdir -p "$OUT_DIR"
cd "$APP_DIR"
PG_DB=${POSTGRES_DB:-lamb_tramites}
PG_USER=${POSTGRES_USER:-lamb_user}
OUT="$OUT_DIR/lamb_tramites_postgres_$TS.dump"
docker compose exec -T postgres pg_dump -U "$PG_USER" -d "$PG_DB" -Fc > "$OUT"
sha256sum "$OUT" > "$OUT.sha256"
echo "Backup PostgreSQL: $OUT"
