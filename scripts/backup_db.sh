#!/usr/bin/env bash
set -euo pipefail
APP_DIR=${APP_DIR:-/home/ubuntu/apps/lamb-tramites}
OUT_DIR=${OUT_DIR:-$APP_DIR/backups}
TS=$(date +%Y%m%d_%H%M%S)
mkdir -p "$OUT_DIR"
cd "$APP_DIR"
CID=$(docker compose ps -q backend)
if [ -z "$CID" ]; then echo "Backend no está levantado"; exit 1; fi
docker compose exec -T backend sh -lc 'test -f /data/lamb_tramites.sqlite && sqlite3 /data/lamb_tramites.sqlite ".backup /data/backup_tmp.sqlite"'
docker cp "$CID:/data/backup_tmp.sqlite" "$OUT_DIR/lamb_tramites_db_$TS.sqlite"
docker compose exec -T backend rm -f /data/backup_tmp.sqlite
sha256sum "$OUT_DIR/lamb_tramites_db_$TS.sqlite" > "$OUT_DIR/lamb_tramites_db_$TS.sqlite.sha256"
echo "Backup DB: $OUT_DIR/lamb_tramites_db_$TS.sqlite"
