#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
set -a
[ -f .env ] && . ./.env
set +a
USER_NAME="${POSTGRES_USER:-lamb_user}"
DB_NAME="${POSTGRES_DB:-lamb_tramites}"

echo "== PostgreSQL app tables =="
docker compose exec -T postgres psql -U "$USER_NAME" -d "$DB_NAME" -c "\dt"

echo "== Ultimas solicitudes =="
docker compose exec -T postgres psql -U "$USER_NAME" -d "$DB_NAME" -c "select id, coalesce(codigo,codigo_solicitud) as codigo, estado, created_at from solicitudes order by id desc limit 10;"

echo "== Estado sync mirror =="
docker compose exec -T postgres psql -U "$USER_NAME" -d "$DB_NAME" -c "select synced_at, table_name, row_count, message from postgres_app_sync_status order by id desc limit 20;"
