# V14.2 - Correccion PostgreSQL app mirror

## Problema corregido
En v14.1 PostgreSQL estaba activo para tablas espejo academicas, pero las tablas core de la aplicacion seguian viviendo en SQLite persistente. Por eso una consulta como:

```sql
select id, codigo, estado, created_at from solicitudes;
```

fallaba con `relation "solicitudes" does not exist`.

## Solucion aplicada
- El backend mantiene compatibilidad con SQLite persistente como fuente local de la app.
- Se agrega espejo sincronizado hacia PostgreSQL para todas las tablas core de la app.
- Se crea automaticamente la tabla `solicitudes` en PostgreSQL, incluyendo alias `codigo` desde `codigo_solicitud`.
- Se sincroniza al iniciar el backend, cada 15 segundos y despues de operaciones POST/PUT/PATCH/DELETE.
- El deploy ejecuta `scripts/sync_app_to_postgres.sh` al finalizar.

## Verificacion

```bash
cd ~/apps/lamb-tramites
bash scripts/sync_app_to_postgres.sh
bash scripts/check_postgres_app_tables.sh
```

Consulta directa:

```bash
docker compose exec -T postgres psql \
  -U "${POSTGRES_USER:-lamb_user}" \
  -d "${POSTGRES_DB:-lamb_tramites}" \
  -c "select id, coalesce(codigo,codigo_solicitud) as codigo, estado, created_at from solicitudes order by id desc limit 10;"
```

## Nota tecnica
Este hotfix permite consultas y auditoria en PostgreSQL sin romper el backend existente. La migracion nativa completa a PostgreSQL requeriria reemplazar todas las llamadas sincronas `better-sqlite3` por una capa async de PostgreSQL o un ORM/query adapter.
