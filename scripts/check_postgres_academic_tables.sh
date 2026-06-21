#!/usr/bin/env bash
set -euo pipefail
APP_DIR=${APP_DIR:-/home/ubuntu/apps/lamb-tramites}
cd "$APP_DIR"
PG_DB=${POSTGRES_DB:-lamb_tramites}
PG_USER=${POSTGRES_USER:-lamb_user}
docker compose exec -T postgres psql -U "$PG_USER" -d "$PG_DB" <<'SQL'
SELECT table_schema, table_name
FROM information_schema.tables
WHERE (table_schema='DAVID' AND table_name IN ('ACAD_CARGA_CURSO','ACAD_PLAN_CURSO','ACAD_CURSO','ACAD_CURSO_DETALLE','ACAD_PLAN_PROGRAMA','ACAD_PROGRAMA_ESTUDIO','ACAD_CURSO_ALUMNO'))
   OR (table_schema='MOISES' AND table_name IN ('PERSONA','PERSONA_NATURAL','PERSONA_NATURAL_ALUMNO'))
   OR (table_schema='LAMB' AND table_name IN ('ACADEMIC_SYNC_JOBS','AUTH_PROVIDER_CONFIG'))
ORDER BY table_schema, table_name;
SQL
