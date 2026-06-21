#!/usr/bin/env bash
set -euo pipefail
APP_DIR=${APP_DIR:-/home/ubuntu/apps/lamb-tramites}
OUT_DIR=${OUT_DIR:-$APP_DIR/backups}
TS=$(date +%Y%m%d_%H%M%S)
mkdir -p "$OUT_DIR"
cd "$APP_DIR"
VOL=$(docker volume ls --format '{{.Name}}' | grep 'lamb_tramites_minio$' | head -1)
if [ -z "$VOL" ]; then echo "Volumen MinIO no encontrado"; exit 1; fi
docker run --rm -v "$VOL:/minio:ro" -v "$OUT_DIR:/backup" alpine sh -lc "cd /minio && tar -czf /backup/lamb_tramites_minio_$TS.tar.gz ."
sha256sum "$OUT_DIR/lamb_tramites_minio_$TS.tar.gz" > "$OUT_DIR/lamb_tramites_minio_$TS.tar.gz.sha256"
echo "Backup MinIO: $OUT_DIR/lamb_tramites_minio_$TS.tar.gz"
