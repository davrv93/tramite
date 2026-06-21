#!/usr/bin/env bash
set -euo pipefail

APP_DIR=${APP_DIR:-/home/ubuntu/apps/lamb-tramites}
cd "$APP_DIR"

echo "==> Verificando contenedores"
docker compose ps

echo ""
echo "==> Verificando health por proxy 39580"
curl -fsS http://localhost:39580/api/health || true

echo ""
echo "==> Verificando health por puerto alterno 48791"
curl -fsS http://localhost:48791/api/health || true

echo ""
echo "==> Cargando .env"
set -a
[ -f .env ] && . ./.env
set +a

echo ""
echo "==> Verificando PostgreSQL"
docker compose exec -T postgres psql \
  -U "${POSTGRES_USER:-lamb_user}" \
  -d "${POSTGRES_DB:-lamb_tramites}" \
  -c 'select current_database(), current_user, now();'

echo ""
echo "==> Tablas academicas DAVID"
docker compose exec -T postgres psql \
  -U "${POSTGRES_USER:-lamb_user}" \
  -d "${POSTGRES_DB:-lamb_tramites}" \
  -c '\dt "DAVID".*'

echo ""
echo "==> Tablas academicas MOISES"
docker compose exec -T postgres psql \
  -U "${POSTGRES_USER:-lamb_user}" \
  -d "${POSTGRES_DB:-lamb_tramites}" \
  -c '\dt "MOISES".*'

echo ""
echo "==> Cursos por persona"
docker compose exec -T postgres psql \
  -U "${POSTGRES_USER:-lamb_user}" \
  -d "${POSTGRES_DB:-lamb_tramites}" \
  -c 'SELECT "ID_PERSONA", COUNT(*) AS cursos FROM "DAVID"."ACAD_CURSO_ALUMNO" GROUP BY "ID_PERSONA" ORDER BY "ID_PERSONA" LIMIT 20;' || true

echo ""
echo "==> Solicitudes en espejo PostgreSQL"
docker compose exec -T postgres psql \
  -U "${POSTGRES_USER:-lamb_user}" \
  -d "${POSTGRES_DB:-lamb_tramites}" \
  -c 'select id, coalesce(codigo,codigo_solicitud) as codigo, estado, created_at from solicitudes order by id desc limit 10;' || true

echo ""
echo "Verificacion terminada."
