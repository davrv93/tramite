# Plan de migracion - Sistema de Tramites LAMB

Version objetivo: v14.3 - PostgreSQL, tablas espejo academicas, sincronizacion y autenticacion configurable.

## 1. Objetivo

Migrar el sistema de tramites LAMB hacia una arquitectura operativa en EC2 con:

- Frontend servido por Nginx en puerto alterno.
- Backend API con proxy same-origin `/api`.
- PostgreSQL como base preparada para datos academicos y espejo de tablas core.
- MinIO para archivos, plantillas, firmas, sellos y documentos.
- Sincronizacion academica al login del alumno y al cierre de retiros.
- Espacio configurable para autenticacion local, OAuth2 o autenticacion institucional propia.

## 2. Alcance funcional

La migracion cubre estos flujos:

1. Login local actual y preparacion para OAuth2/custom auth.
2. Alumno autenticado sin busqueda manual de codigo.
3. Sincronizacion de datos academicos al iniciar sesion.
4. Solicitud de tramite simple con reemplazo de variables.
5. Retiro definitivo.
6. Retiro temporal.
7. Retiro de asignatura con seleccion de cursos.
8. Revision del Director de Escuela.
9. Procesamiento por Secretaria General.
10. Actualizacion local de cursos retirados.
11. Generacion de jobs para sincronizar con el sistema academico externo.
12. Persistencia de archivos en MinIO.
13. Backups de SQLite operativo, PostgreSQL y MinIO.

## 3. Tablas academicas que deben existir

El sistema incluye estructuras espejo para las tablas academicas compartidas y relacionadas:

### Esquema DAVID

- `DAVID.ACAD_CARGA_CURSO`
- `DAVID.ACAD_PLAN_CURSO`
- `DAVID.ACAD_CURSO`
- `DAVID.ACAD_CURSO_DETALLE`
- `DAVID.ACAD_PLAN_PROGRAMA`
- `DAVID.ACAD_PROGRAMA_ESTUDIO`
- `DAVID.ACAD_CURSO_ALUMNO`

### Esquema MOISES

- `MOISES.PERSONA`
- `MOISES.PERSONA_NATURAL`
- `MOISES.PERSONA_NATURAL_ALUMNO`

> Nota: en PostgreSQL, cuando se usan nombres con mayusculas y esquemas tipo Oracle, las consultas deben usar comillas dobles, por ejemplo: `"DAVID"."ACAD_CURSO_ALUMNO"`.

## 4. Arquitectura recomendada de migracion

### Fase 0 - Respaldo inicial

Antes de cambiar cualquier version:

```bash
cd ~/apps/lamb-tramites
bash scripts/backup_db.sh
bash scripts/backup_minio.sh
bash scripts/backup_postgres.sh
```

Guardar los respaldos fuera del servidor si el ambiente se volvera importante para demostraciones.

### Fase 1 - Despliegue v14.3

```bash
cd ~/Downloads
unzip lamb_tramites_upeu_ec2_ready_v14_3_migracion_manual.zip -d lamb_tramites_v14_3
cd lamb_tramites_v14_3
PEM=$HOME/Downloads/cur.pem bash scripts/deploy_ec2.sh 18.223.188.232 ubuntu
```

### Fase 2 - Verificar contenedores

```bash
ssh -i ~/Downloads/cur.pem ubuntu@18.223.188.232
cd ~/apps/lamb-tramites
docker compose ps
curl http://localhost:39580/api/health
curl http://localhost:48791/api/health
```

### Fase 3 - Verificar PostgreSQL

```bash
cd ~/apps/lamb-tramites
bash scripts/check_postgres_academic_tables.sh
bash scripts/check_postgres_app_tables.sh
```

Consulta directa:

```bash
set -a
. ./.env
set +a

docker compose exec -T postgres psql \
  -U "${POSTGRES_USER:-lamb_user}" \
  -d "${POSTGRES_DB:-lamb_tramites}" \
  -c 'SELECT "ID_PERSONA", COUNT(*) AS cursos FROM "DAVID"."ACAD_CURSO_ALUMNO" GROUP BY "ID_PERSONA" ORDER BY "ID_PERSONA";'
```

### Fase 4 - Poblar cursos para alumnos de prueba

```bash
cd ~/apps/lamb-tramites
bash scripts/seed_courses_all_students.sh
```

Si ya hubo pruebas de retiro y se quieren reactivar cursos demo:

```bash
REACTIVAR_CURSOS=1 bash scripts/seed_courses_all_students.sh
```

### Fase 5 - Configurar sincronizacion academica

Desde la aplicacion:

1. Entrar como Admin.
2. Abrir `Admin > Configuracion`.
3. Ir a `Sincronizacion academica`.
4. Configurar:
   - URL base de API academica.
   - Token o credencial de integracion.
   - Endpoint de alumno.
   - Endpoint de cursos.
   - Endpoint de retiro/sync.
   - Activar `sincronizar al login`.
   - Activar `fallback local`.
   - Activar `push automatico al terminar retiro`.

### Fase 6 - Activar worker de sincronizacion

```bash
cd ~/apps/lamb-tramites
bash scripts/install_academic_sync_cron.sh
```

Ejecutar manualmente para probar:

```bash
bash scripts/academic_sync_worker.sh
```

### Fase 7 - Configurar autenticacion

La aplicacion deja preparado el espacio para autenticacion local, OAuth2 o autenticacion propia.

Variables sugeridas en `.env`:

```env
AUTH_PROVIDER=local

# OAuth2 institucional
OAUTH2_ENABLED=0
OAUTH2_ISSUER_URL=https://login.institucional.edu/oauth2
OAUTH2_CLIENT_ID=colocar_client_id
OAUTH2_CLIENT_SECRET=colocar_client_secret
OAUTH2_CALLBACK_URL=http://18.223.188.232:39580/api/auth/oauth2/callback
OAUTH2_SCOPES=openid profile email

# Autenticacion propia
CUSTOM_AUTH_ENABLED=0
CUSTOM_AUTH_LOGIN_URL=https://api.institucional.edu/auth/login
CUSTOM_AUTH_PROFILE_URL=https://api.institucional.edu/auth/me
CUSTOM_AUTH_TOKEN_HEADER=Authorization
```

Modo recomendado para demostracion:

```env
AUTH_PROVIDER=local
OAUTH2_ENABLED=0
CUSTOM_AUTH_ENABLED=0
```

Modo recomendado para piloto institucional:

```env
AUTH_PROVIDER=oauth2
OAUTH2_ENABLED=1
CUSTOM_AUTH_ENABLED=0
```

Modo recomendado si ya existe API propia de autenticacion:

```env
AUTH_PROVIDER=custom
OAUTH2_ENABLED=0
CUSTOM_AUTH_ENABLED=1
```

Despues de editar `.env`:

```bash
docker compose restart backend frontend
```

## 5. Flujo de retiro academico

### Retiro de asignatura

1. Alumno inicia sesion.
2. El sistema sincroniza o lee sus cursos.
3. Alumno elige `Retiro de asignatura`.
4. Selecciona cursos.
5. Registra motivo.
6. Director de Escuela revisa.
7. Si acepta, Secretaria General procesa.
8. El sistema actualiza cursos seleccionados como retirados.
9. Se crea job en `oracle_sync_jobs` para empujar cambios al sistema academico externo.

### Retiro temporal

1. Alumno inicia solicitud.
2. Registra motivo y periodo.
3. Director de Escuela revisa.
4. Secretaria General procesa.
5. Se registra job de sincronizacion academica.

### Retiro definitivo

1. Alumno inicia solicitud.
2. Registra motivo.
3. Director de Escuela revisa.
4. Secretaria General procesa.
5. Se registra cierre academico y job de sincronizacion.

## 6. Validaciones antes de una demo

```bash
cd ~/apps/lamb-tramites

docker compose ps
curl http://localhost:39580/api/health
bash scripts/check_postgres_academic_tables.sh
bash scripts/check_postgres_app_tables.sh
bash scripts/seed_courses_all_students.sh
```

Entrar como alumno:

```text
http://18.223.188.232:39580
jorge.quispe@upeu.edu.pe
est123
```

Probar:

1. Nueva solicitud simple.
2. Ver documento generado con variables reemplazadas.
3. Nueva solicitud de retiro de asignatura.
4. Seleccionar cursos.
5. Entrar como Director de Escuela y aprobar.
6. Entrar como Secretaria General y procesar.
7. Revisar que los cursos cambiaron de estado.

## 7. Rollback

Si algo falla:

```bash
cd ~/apps/lamb-tramites
docker compose logs --tail=120 backend
docker compose down --remove-orphans
```

Restaurar backup SQLite:

```bash
bash scripts/restore_db.sh /ruta/al/backup.sqlite.gz
```

Restaurar MinIO:

```bash
bash scripts/restore_minio.sh /ruta/al/backup_minio.tar.gz
```

Restaurar PostgreSQL:

```bash
bash scripts/restore_postgres.sh /ruta/al/backup_postgres.sql.gz
```

Volver a levantar:

```bash
docker compose up -d
```

## 8. Criterios de cierre

El piloto se considera listo cuando:

- El login funciona por `39580`.
- El API responde por `/api/health` desde el mismo puerto.
- Todos los alumnos de prueba tienen cursos.
- Las tablas academicas existen en PostgreSQL.
- Se puede crear una solicitud simple y ver variables reemplazadas.
- Se puede crear retiro de asignatura seleccionando cursos.
- Director de Escuela puede aceptar/rechazar.
- Secretaria General puede procesar.
- Los cursos retirados cambian de estado localmente.
- Se genera job de sincronizacion externa.
- Los respaldos se ejecutan correctamente.

