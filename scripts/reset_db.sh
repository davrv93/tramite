#!/usr/bin/env bash
set -euo pipefail

echo "Esto eliminara la base SQLite persistente y volvera a cargar seed data."
echo "Por defecto NO elimina archivos MinIO/subidos. Usa RESET_FILES=1 para borrar adjuntos."
read -r -p "Continuar? [y/N]: " ok
if [[ ! "$ok" =~ ^[Yy]$ ]]; then
  echo "Cancelado."
  exit 0
fi

docker compose down
# El volumen contiene /data/lamb_tramites.sqlite. Al eliminarlo se recrea con seed al iniciar.
docker volume rm lamb-tramites-upeu_lamb_tramites_data 2>/dev/null || true

if [ "${RESET_FILES:-0}" = "1" ]; then
  docker volume rm lamb-tramites-upeu_lamb_tramites_uploads 2>/dev/null || true
  docker volume rm lamb-tramites-upeu_lamb_tramites_minio 2>/dev/null || true
fi

docker compose up --build -d
