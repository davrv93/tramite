# V14 - PostgreSQL, tablas espejo académicas y autenticación extensible

## Objetivo

Esta versión agrega PostgreSQL al bundle EC2 y crea las tablas espejo necesarias para interoperar con el sistema académico Oracle. El sistema conserva el flujo funcional existente y agrega sincronización hacia PostgreSQL para que los cursos y retiros puedan auditarse y usarse como puente con otro servicio académico.

## Puertos super alternos por defecto

| Servicio | Puerto público |
|---|---:|
| Frontend | 48791 |
| Backend API | 48792 |
| MinIO API | 48793 |
| MinIO Console | 48794 |
| PostgreSQL | 48795 |

Estos valores se pueden cambiar por variables de entorno antes del deploy.

## Tablas académicas creadas en PostgreSQL

Se crean schemas y tablas con nombres estilo Oracle, usando identificadores quoted:

- `"DAVID"."ACAD_CARGA_CURSO"`
- `"DAVID"."ACAD_PLAN_CURSO"`
- `"DAVID"."ACAD_CURSO"`
- `"DAVID"."ACAD_CURSO_DETALLE"`
- `"DAVID"."ACAD_PLAN_PROGRAMA"`
- `"DAVID"."ACAD_PROGRAMA_ESTUDIO"`
- `"DAVID"."ACAD_CURSO_ALUMNO"`
- `"MOISES"."PERSONA"`
- `"MOISES"."PERSONA_NATURAL"`
- `"MOISES"."PERSONA_NATURAL_ALUMNO"`
- `"LAMB"."ACADEMIC_SYNC_JOBS"`
- `"LAMB"."AUTH_PROVIDER_CONFIG"`

Archivos SQL:

```txt
postgres/init/001_academic_oracle_mirror.sql
postgres/init/002_seed_academic_demo.sql
```

## Sincronización académica

### Al login del alumno

Cuando el alumno inicia sesión:

1. Se ejecuta la sincronización académica existente.
2. Si hay API académica configurada, consume alumno/cursos desde esa API.
3. Si la API falla o no existe, usa los cursos locales demo.
4. Luego refleja los datos en PostgreSQL dentro de schemas `DAVID` y `MOISES`.

### Al completar retiro

Cuando se procesa un retiro definitivo, temporal o de asignatura:

1. Se actualiza la tabla local `acad_curso_alumno`.
2. Se actualiza `"DAVID"."ACAD_CURSO_ALUMNO"` en PostgreSQL.
3. Se crea job en `oracle_sync_jobs` y también en `"LAMB"."ACADEMIC_SYNC_JOBS"`.
4. Si hay API académica configurada, se empuja el cambio al servicio externo.

## Configuración de APIs académicas

En el sistema:

```txt
Admin > Configuración > Sincronización académica
```

Puedes configurar:

- URL base de API académica.
- Token Bearer.
- endpoint de alumno.
- endpoint de cursos.
- endpoint de retiro/sync.
- sincronización al login.
- fallback local.
- push automático al terminar retiro.

## Autenticación OAuth2 o propia

La v14 deja el espacio para cambiar la autenticación sin romper el login demo.

Variables:

```env
AUTH_MODE=local
OAUTH2_ISSUER=
OAUTH2_AUTHORIZATION_URL=
OAUTH2_TOKEN_URL=
OAUTH2_USERINFO_URL=
OAUTH2_CLIENT_ID=
OAUTH2_CLIENT_SECRET=
OAUTH2_REDIRECT_URI=
CUSTOM_AUTH_LOGIN_URL=
CUSTOM_AUTH_ME_URL=
CUSTOM_AUTH_TOKEN=
```

Endpoints disponibles:

```txt
GET /api/auth/provider-config
GET /api/auth/oauth2/login-url
```

`AUTH_MODE=local` mantiene usuarios internos. `AUTH_MODE=oauth2` activa el espacio OAuth2/OIDC. `AUTH_MODE=custom` reserva integración con API propia de autenticación.

## Comandos EC2

Deploy:

```bash
PEM=$HOME/Downloads/cur.pem bash scripts/deploy_ec2.sh 18.223.188.232 ubuntu
```

Verificar tablas PostgreSQL:

```bash
cd ~/apps/lamb-tramites
bash scripts/check_postgres_academic_tables.sh
```

Health PostgreSQL desde API:

```bash
curl -H "Authorization: Bearer TOKEN_ADMIN" http://localhost:48792/api/postgres/academic-health
```

Backups:

```bash
bash scripts/backup_postgres.sh
bash scripts/backup_minio.sh
bash scripts/install_backup_cron.sh
```

Restore PostgreSQL:

```bash
bash scripts/restore_postgres.sh backups/lamb_tramites_postgres_YYYYMMDD_HHMMSS.dump
```

## Nota de operación

No usar:

```bash
docker compose down -v
```

Eso elimina volúmenes de PostgreSQL, MinIO y datos persistentes.
