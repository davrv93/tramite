# LAMB Trámites UPeU - v6 catálogo + visor

Actualización: `/admin/catalogo` ahora tiene CRUD real para categorías, documentos, requisitos, rutas/etapas y archivos persistentes con MinIO. El ZIP no incluye `frontend/package-lock.json`; el frontend ya va precompilado en `frontend/dist` para evitar `npm ci` en EC2.

# Lamb Trámites - UPeU Lima

Aplicación de trámites académicos con frontend React/Vite, backend Express, SQLite persistente y MinIO para adjuntos.

## Accesos rápidos

```bash
chmod +x iniciar.sh
./iniciar.sh
```

URLs locales por defecto:

| Servicio | URL |
|---|---|
| Frontend | http://localhost:39580 |
| Backend health | http://localhost:39581/api/health |
| API same-origin | http://localhost:39580/api/health |
| MinIO API | http://localhost:39582 |
| MinIO Console | http://localhost:39583 |

Credenciales seed:

| Rol | Email | Password |
|---|---|---|
| Admin | abel.sangama@upeu.edu.pe | admin123 |
| Secretaria | nicolle.esquivel@upeu.edu.pe | sec123 |
| Estudiante | jorge.quispe@upeu.edu.pe | est123 |
| Secretaria Finanzas | elena.torres@upeu.edu.pe | sec123 |
| Secretaria Registro | renato.vargas@upeu.edu.pe | sec123 |

## Cambios incluidos

- Colores ajustados para acercarse a los prototipos: azul institucional profundo, cian/turquesa para acción y dorado para ayuda/énfasis.
- Login validado contra backend y sesión persistente al presionar F5 mediante `localStorage` + `/api/auth/me`.
- Backend protegido con token simple tipo Bearer para las rutas principales.
- Dashboard y notificaciones leen al usuario autenticado, no un usuario hardcodeado.
- Base SQLite persistente en volumen Docker: `lamb_tramites_data`.
- Adjuntos reales: la creación de solicitud sube archivos por API y los guarda en MinIO (`lamb_tramites_minio`) con fallback a volumen local (`lamb_tramites_uploads`).
- Seed data ampliada: usuarios, estudiantes, documentos, requisitos, rutas, solicitudes, historial, adjuntos, plantillas, instituciones y notificaciones.
- Frontend en producción con Nginx y proxy `/api` hacia el backend para evitar CORS y no depender de `localhost` en EC2.
- Página de pagos pendientes agregada y ruta `/pagos` corregida.
- Script de despliegue EC2 con PEM `~/Downloads/cur.pem`, IP por defecto `18.223.188.232`, instalación de Docker, firewall local y arranque por Docker Compose.
- Módulo Admin > Configuración para firmantes, VB automático/manual y órganos colegiados.
- Flujo ampliado con validación de requisitos, aprobación de Consejo de Facultad, Consejo Universitario, VB Secretaría General, firma de Decanato/Rectorado y auditoría.
- Módulo Admin > Auditoría con trazabilidad de creación de solicitud, adjuntos, requisitos, etapas y firmas.

## Actualización V6

- Descarga de adjuntos corregida: ya no abre una URL protegida sin token.
- Nuevo visor interno para PDF, imágenes y texto.
- Botones separados: Ver documento y Descargar.
- Aplicado en `/admin/catalogo` y en el detalle de solicitud.
- El frontend sigue precompilado y no se incluye `frontend/package-lock.json`.


## Puertos alternos

Por defecto:

```env
APP_PORT=39580
API_PORT=39581
MINIO_API_PORT=39582
MINIO_CONSOLE_PORT=39583
VITE_API_URL=/api
STORAGE_PROVIDER=minio
```

Puedes cambiarlos en `.env` antes de levantar la app.

## Comandos útiles

```bash
# Ver logs
docker compose logs -f

# Ver estado
docker compose ps

# Reiniciar servicios
docker compose restart

# Resetear base persistente y recargar seed
bash scripts/reset_db.sh
```

## Despliegue EC2 desde macOS

Requisitos locales:

- PEM en `~/Downloads/cur.pem`.
- IP pública o DNS de EC2.
- Tu usuario SSH, usualmente `ubuntu`.
- Opcional: AWS CLI configurado localmente para abrir automáticamente el Security Group.

Ejecuta desde la raíz del proyecto:

```bash
bash scripts/deploy_ec2.sh 18.223.188.232 ubuntu
```

El script instala Docker en la instancia, abre `39580/tcp` y `39581/tcp` en `ufw`, copia el proyecto, genera `.env` remoto y ejecuta `docker compose up --build -d`.

Si la app no abre desde internet, revisa el Security Group de AWS y permite TCP `39580` y `39581`. La consola MinIO usa `39583`, mantenla cerrada en Security Group salvo que necesites administrarla desde fuera. El script intenta hacerlo automáticamente si tu AWS CLI local tiene permisos.

## Despliegue EC2 sin `npm ci` en frontend

Esta version incluye `frontend/dist` precompilado y el `frontend/Dockerfile` solo sirve archivos estaticos con Nginx. Por eso, al ejecutar `docker compose build` en EC2 ya no debe aparecer el paso largo:

```txt
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi
```

Si aparece, el servidor aun tiene una version anterior del proyecto. Vuelve a copiar/desplegar este ZIP o ejecuta `bash scripts/deploy_ec2.sh <IP_EC2> ubuntu` desde macOS.

Para forzar reconstruccion limpia en EC2:

```bash
cd ~/apps/lamb-tramites
docker compose down --remove-orphans
docker builder prune -f
docker compose build --progress=plain
docker compose up -d
```

## Ruta secreta de habilitación del sistema

Ruta: `http://18.223.188.232:39580/lamb-control-2026`

Clave por defecto: `LAMB-2026-CONTROL`

Para cambiarla al desplegar:

```bash
SECRET_SYSTEM_KEY='TU_CLAVE_SEGURA' bash scripts/deploy_ec2.sh 18.223.188.232 ubuntu
```

El estado queda persistido en SQLite dentro de `sistema_config` (`system_enabled`).

## v4 - Chatbot de consultas

Esta versión agrega el widget **Asistente LAMB**. Se habilita por defecto y puede desactivarse desde:

`Admin > Configuración > Chatbot de consultas`

El asistente responde usando la información real de la base de datos del sistema: solicitudes, requisitos, pagos, adjuntos, etapas, firmas, VB, consejo y catálogo de servicios. El historial queda guardado en las tablas `chat_conversaciones` y `chat_mensajes`.

## v8 cierre funcional

Incluye pagos vinculados al wizard, adjuntos seed físicos, plantillas funcionales, documentos finales PDF, modales de consejo/firma, perfil/configuración/ayuda reales, enlaces temporales, roles especializados, versionado de rutas, borrado lógico y recuperación de contraseña demo.

Despliegue rápido:

```bash
PEM=$HOME/Downloads/cur.pem bash scripts/deploy_ec2.sh 18.223.188.232 ubuntu
```

## V9 - Plantillas demo con variables

Esta version permite usar plantillas ya cargadas para documentos y para firmas/VB/consejo cuando todavia no existe una firma real aplicada. Las firmas faltantes se muestran como DEMO / SIN VALIDEZ LEGAL y no se registran como firma real.

Variables disponibles: ver `docs/V9_PLANTILLAS_DEMO_VARIABLES.md`.

## V10 - Plantillas PDF base reales

Las plantillas seed ahora descargan PDFs reales y se sincronizan automaticamente hacia MinIO en el arranque del backend. Ver `docs/V10_PLANTILLAS_PDF_MINIO.md`.

## V12 - Retiros académicos

Incluye retiro definitivo, retiro temporal y retiro de asignatura con selección de cursos, ruta Director de Escuela -> Secretaría General y sincronización académica demostrativa sobre tablas espejo Oracle. Ver `docs/V12_RETIROS_SYNC_ACADEMICO.md`.

Credencial Director de Escuela:

```txt
director.escuela@upeu.edu.pe
sec123
```


## V14 - PostgreSQL + OAuth2/custom auth ready

Esta version agrega PostgreSQL al Docker Compose con puertos muy alternos y crea tablas espejo academicas en schemas `DAVID`, `MOISES` y `LAMB`.

Puertos por defecto:

- Frontend: `48791`
- Backend API: `48792`
- MinIO API: `48793`
- MinIO Console: `48794`
- PostgreSQL: `48795`

Tablas espejo principales:

- `DAVID.ACAD_CARGA_CURSO`
- `DAVID.ACAD_PLAN_CURSO`
- `DAVID.ACAD_CURSO`
- `DAVID.ACAD_CURSO_DETALLE`
- `DAVID.ACAD_PLAN_PROGRAMA`
- `DAVID.ACAD_PROGRAMA_ESTUDIO`
- `DAVID.ACAD_CURSO_ALUMNO`
- `MOISES.PERSONA`
- `MOISES.PERSONA_NATURAL`
- `MOISES.PERSONA_NATURAL_ALUMNO`

Documentacion: `docs/V14_POSTGRES_AUTH_SYNC.md`.

Verificacion en EC2:

```bash
cd ~/apps/lamb-tramites
bash scripts/check_postgres_academic_tables.sh
```

## V14.2 - Verificacion PostgreSQL de tablas app

Si necesitas comprobar que las solicitudes aparecen en PostgreSQL:

```bash
cd ~/apps/lamb-tramites
bash scripts/sync_app_to_postgres.sh
bash scripts/check_postgres_app_tables.sh
```


## V14.8.2 - OAuth UPeU PROD

Para validar OAuth desde el contenedor backend:

```bash
cd ~/apps/lamb-tramites
curl http://localhost:39580/api/auth/provider-config
OAUTH_TEST_USERNAME=usuario OAUTH_TEST_PASSWORD='clave' bash scripts/test_oauth_from_backend_env.sh
```

Debe usar `https://oauth.upeu.edu.pe/oauth/token/`, no `/o/token`.
