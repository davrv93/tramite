#!/usr/bin/env bash
set -euo pipefail
BACKUP=${1:-}
APP_DIR=${APP_DIR:-/home/ubuntu/apps/lamb-tramites}
if [ -z "$BACKUP" ] || [ ! -f "$BACKUP" ]; then echo "Uso: bash scripts/restore_minio.sh /ruta/backup_minio.tar.gz"; exit 1; fi
cd "$APP_DIR"
docker compose stop minio
VOL=$(docker volume ls --format '{{.Name}}' | grep 'lamb_tramites_minio$' | head -1)
if [ -z "$VOL" ]; then docker volume create lamb_tramites_upeu_lamb_tramites_minio >/dev/null; VOL=lamb_tramites_upeu_lamb_tramites_minio; fi
docker run --rm -v "$VOL:/minio" -v "$(dirname "$BACKUP"):/backup" alpine sh -lc "rm -rf /minio/* && tar -xzf /backup/$(basename "$BACKUP") -C /minio"
docker compose up -d minio
echo "MinIO restaurado desde $BACKUP"
