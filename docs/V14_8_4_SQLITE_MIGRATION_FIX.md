# V14.8.4 - Corrección de migración SQLite para OAuth

## Problema corregido

En bases persistentes provenientes de versiones anteriores, el backend podía caer al iniciar con:

```txt
SqliteError: Cannot add a column with non-constant default
```

La causa era que SQLite no permite ejecutar `ALTER TABLE ADD COLUMN` con defaults dinámicos como `DEFAULT (datetime('now'))`.

## Solución

- Las columnas `estudiantes.created_at` y `estudiantes.updated_at` se agregan como `TEXT` sin default dinámico.
- Después de crear la columna, se actualizan los registros existentes con `datetime('now')`.
- `ensureColumn()` ahora tiene fallback defensivo para defaults no constantes.

## Validación sugerida

```bash
cd ~/apps/lamb-tramites
docker compose ps
curl http://localhost:39580/api/health
curl http://localhost:39580/api/auth/provider-config
```

Prueba OAuth:

```bash
curl -i -X POST http://localhost:39580/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"davidroncal","password":"TU_PASSWORD"}'
```
