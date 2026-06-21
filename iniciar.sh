#!/usr/bin/env bash
set -euo pipefail

APP_PORT=${APP_PORT:-39580}
API_PORT=${API_PORT:-39581}
MINIO_CONSOLE_PORT=${MINIO_CONSOLE_PORT:-39583}

echo ""
echo "============================================================"
echo "  LAMB TRAMITES - UPeU Lima"
echo "============================================================"
echo "  Frontend : http://localhost:${APP_PORT}"
echo "  Backend  : http://localhost:${API_PORT}/api/health"
echo "  MinIO    : http://localhost:${MINIO_CONSOLE_PORT}"
echo "------------------------------------------------------------"
echo "  Admin      : abel.sangama@upeu.edu.pe / admin123"
echo "  Secretaria : nicolle.esquivel@upeu.edu.pe / sec123"
echo "  Estudiante : jorge.quispe@upeu.edu.pe / est123"
echo "============================================================"
echo ""

if ! command -v docker >/dev/null 2>&1; then
  echo "ERROR: Docker no esta instalado o no esta en PATH."
  exit 1
fi

if [ ! -f .env ]; then
  cp .env.example .env
fi

docker compose down --remove-orphans
docker compose up --build -d

echo ""
echo "Esperando backend..."
for i in $(seq 1 30); do
  if curl -sf "http://localhost:${API_PORT}/api/health" >/dev/null 2>&1; then
    echo "Backend OK"
    break
  fi
  if [ "$i" = "30" ]; then
    echo "El backend tardo mas de lo esperado. Revisa: docker compose logs backend"
  fi
  sleep 2
done

echo ""
echo "Sistema listo: http://localhost:${APP_PORT}"
echo "Logs: docker compose logs -f"
echo "Detener: docker compose down"
echo ""
