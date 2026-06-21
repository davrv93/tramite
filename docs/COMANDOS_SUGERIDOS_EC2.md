# Comandos sugeridos EC2 - Sistema de Tramites LAMB

Este archivo resume comandos utiles para operar el sistema en EC2.

## 1. Conectarse al servidor

```bash
ssh -i ~/Downloads/cur.pem ubuntu@18.223.188.232
```

## 2. Entrar al proyecto

```bash
cd ~/apps/lamb-tramites
```

## 3. Ver contenedores

```bash
docker compose ps
```

## 4. Levantar o reiniciar

```bash
docker compose up -d
```

Reconstruir despues de desplegar nueva version:

```bash
docker compose down --remove-orphans
docker compose up -d --build
```

No usar salvo emergencia:

```bash
docker compose down -v
```

Ese comando borra volumenes persistentes.

## 5. Revisar salud del sistema

```bash
curl http://localhost:39580/api/health
curl http://localhost:48791/api/health
```

## 6. Revisar logs

```bash
docker compose logs --tail=120 backend
docker compose logs --tail=120 frontend
docker compose logs --tail=120 postgres
docker compose logs --tail=120 minio
```

Seguir logs en vivo:

```bash
docker compose logs -f backend
```

## 7. Verificar PostgreSQL

```bash
bash scripts/check_postgres_academic_tables.sh
bash scripts/check_postgres_app_tables.sh
```

Consulta basica:

```bash
set -a
. ./.env
set +a

docker compose exec -T postgres psql \
  -U "${POSTGRES_USER:-lamb_user}" \
  -d "${POSTGRES_DB:-lamb_tramites}" \
  -c 'select current_database(), current_user, now();'
```

## 8. Ver tablas academicas

```bash
docker compose exec -T postgres psql \
  -U "${POSTGRES_USER:-lamb_user}" \
  -d "${POSTGRES_DB:-lamb_tramites}" \
  -c '\dt "DAVID".*'
```

```bash
docker compose exec -T postgres psql \
  -U "${POSTGRES_USER:-lamb_user}" \
  -d "${POSTGRES_DB:-lamb_tramites}" \
  -c '\dt "MOISES".*'
```

## 9. Ver cursos por alumno en PostgreSQL

```bash
docker compose exec -T postgres psql \
  -U "${POSTGRES_USER:-lamb_user}" \
  -d "${POSTGRES_DB:-lamb_tramites}" \
  -c 'SELECT "ID_PERSONA", COUNT(*) AS cursos FROM "DAVID"."ACAD_CURSO_ALUMNO" GROUP BY "ID_PERSONA" ORDER BY "ID_PERSONA";'
```

## 10. Sembrar cursos para todos los alumnos

```bash
bash scripts/seed_courses_all_students.sh
```

Reactivar cursos demo despues de muchas pruebas:

```bash
REACTIVAR_CURSOS=1 bash scripts/seed_courses_all_students.sh
```

## 11. Sincronizar app hacia PostgreSQL espejo

```bash
bash scripts/sync_app_to_postgres.sh
```

## 12. Ejecutar worker academico

```bash
bash scripts/academic_sync_worker.sh
```

Instalar cron del worker:

```bash
bash scripts/install_academic_sync_cron.sh
```

Ver cron instalado:

```bash
crontab -l
```

## 13. Backups

SQLite operativo:

```bash
bash scripts/backup_db.sh
```

MinIO:

```bash
bash scripts/backup_minio.sh
```

PostgreSQL:

```bash
bash scripts/backup_postgres.sh
```

Instalar backup automatico:

```bash
bash scripts/install_backup_cron.sh
```

## 14. Restauracion

```bash
bash scripts/restore_db.sh /ruta/backup.sqlite.gz
bash scripts/restore_minio.sh /ruta/backup_minio.tar.gz
bash scripts/restore_postgres.sh /ruta/backup_postgres.sql.gz
```

## 15. Puertos usados

Compatibilidad:

```text
Frontend: 39580
API por proxy: http://IP:39580/api
```

Puertos alternos v14:

```text
Frontend alterno: 48791
API directo:       48792
MinIO API:         48793
MinIO consola:     48794
PostgreSQL:        48795
```

## 16. Reglas AWS Security Group sugeridas

Abrir publicamente:

```text
TCP 39580
TCP 48791
TCP 48794 solo si se necesita usar consola MinIO desde fuera
```

Mantener cerrado si no es necesario:

```text
48792 API directo
48793 MinIO API
48795 PostgreSQL
```

## 17. Usuarios demo principales

```text
Admin:              abel.sangama@upeu.edu.pe / admin123
Secretaria General: marta.secretaria.general@upeu.edu.pe / sec123
Director Escuela:   director.escuela@upeu.edu.pe / sec123
Finanzas:           felipe.finanzas@upeu.edu.pe / sec123
Registro Academico: patricia.registro@upeu.edu.pe / sec123
Alumno:             jorge.quispe@upeu.edu.pe / est123
MinIO:              lambadmin / lambadmin123
Ruta secreta:       /lamb-control-2026 / LAMB-2026-CONTROL
```

## 18. Prueba rapida completa

```bash
cd ~/apps/lamb-tramites
bash scripts/seed_courses_all_students.sh
curl http://localhost:39580/api/health
```

Desde el navegador:

1. Entrar por `http://18.223.188.232:39580`.
2. Iniciar sesion como alumno.
3. Crear retiro de asignatura.
4. Seleccionar cursos.
5. Enviar solicitud.
6. Entrar como Director de Escuela y aprobar.
7. Entrar como Secretaria General y procesar.
8. Verificar cursos retirados.

