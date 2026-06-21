# V14.6 — Integración OAuth2 UPeU + APIs académicas LAMB-Trámites

Esta versión integra el sistema de trámites con el ecosistema académico existente para evitar que funcione como una app aislada.

## 1. Autenticación

La app soporta tres modos:

- `AUTH_MODE=local`: usuarios internos seed/demo.
- `AUTH_MODE=oauth2`: redirige al OAuth institucional UPeU y luego emite sesión local JWT para Lamb-Trámites.
- `AUTH_MODE=custom`: permite recibir/validar un token externo emitido por otra app Laravel mediante `CUSTOM_AUTH_ME_URL`.

### OAuth2 dev sugerido

```bash
AUTH_MODE=oauth2
OAUTH2_ISSUER=https://oauth-dev.upeu.edu.pe
OAUTH2_AUTHORIZATION_URL=https://oauth-dev.upeu.edu.pe/oauth/authorize
OAUTH2_TOKEN_URL=https://oauth-dev.upeu.edu.pe/oauth/token
OAUTH2_USERINFO_URL=https://oauth-dev.upeu.edu.pe/api/user
OAUTH2_INTROSPECT_URL=https://oauth-dev.upeu.edu.pe/oauth/introspect/
OAUTH2_CLIENT_ID=<CLIENT_ID_DEV>
OAUTH2_CLIENT_SECRET=<CLIENT_SECRET_DEV>
OAUTH2_REDIRECT_URI=http://18.223.188.232:39580/oauth2/callback
```

### OAuth2 prod sugerido

```bash
AUTH_MODE=oauth2
OAUTH2_ISSUER=https://oauth.upeu.edu.pe
OAUTH2_AUTHORIZATION_URL=https://oauth.upeu.edu.pe/oauth/authorize
OAUTH2_TOKEN_URL=https://oauth.upeu.edu.pe/oauth/token
OAUTH2_USERINFO_URL=https://oauth.upeu.edu.pe/api/user
OAUTH2_INTROSPECT_URL=https://oauth.upeu.edu.pe/oauth/introspect/
OAUTH2_CLIENT_ID=<CLIENT_ID_PROD>
OAUTH2_CLIENT_SECRET=<CLIENT_SECRET_PROD>
OAUTH2_REDIRECT_URI=https://lamb-academic.upeu.edu.pe/convalidation/dist/oauth2/callback
```

> No se recomienda versionar secretos reales dentro del ZIP. Pásalos como variables de entorno desde Jenkins, EC2 o un gestor de secretos.

## 2. APIs académicas LAMB-Trámites

Contrato implementado:

### Datos académicos del alumno

```http
POST {BASE_URL}/api/lamb-tramites/student-academic-info
Authorization: <TOKEN_ESTATICO>
Content-Type: application/json

{ "username": "marioccallo" }
```

La respuesta puede incluir:

- `plan_programa`
- `plan_curso`
- `curso_alumno`
- `carga_curso`

El sistema guarda esa información en tablas espejo locales y en PostgreSQL mirror.

### Retirar cursos del alumno

```http
POST {BASE_URL}/api/lamb-tramites/withdraw-courses
Authorization: <TOKEN_ESTATICO>
Content-Type: application/json

{ "codigo": "201912345", "id_curso_alumno": [111, 222, 333] }
```

El sistema actualiza localmente `acad_curso_alumno.estado = 3`, registra auditoría, genera job de sincronización y luego llama al servicio externo.

## 3. Ambientes

### Dev

```bash
ACADEMIC_API_BASE_URL=https://www.upeu.dev/lamb-academic/backs/resources
ACADEMIC_API_CONTRACT=lamb_tramites
ACADEMIC_API_AUTH_SCHEME=raw
ACADEMIC_API_STUDENT_ENDPOINT=/api/lamb-tramites/student-academic-info
ACADEMIC_API_COURSES_ENDPOINT=/api/lamb-tramites/student-academic-info
ACADEMIC_API_WITHDRAWAL_ENDPOINT=/api/lamb-tramites/withdraw-courses
ACADEMIC_API_STATIC_TOKEN=<TOKEN_ESTATICO>
```

### Prod

```bash
ACADEMIC_API_BASE_URL=https://api-lamb-academic.upeu.edu.pe/resources
ACADEMIC_API_CONTRACT=lamb_tramites
ACADEMIC_API_AUTH_SCHEME=raw
ACADEMIC_API_STUDENT_ENDPOINT=/api/lamb-tramites/student-academic-info
ACADEMIC_API_COURSES_ENDPOINT=/api/lamb-tramites/student-academic-info
ACADEMIC_API_WITHDRAWAL_ENDPOINT=/api/lamb-tramites/withdraw-courses
ACADEMIC_API_STATIC_TOKEN=<TOKEN_ESTATICO>
```

## 4. Flujo integrado

1. El usuario ingresa por OAuth2 UPeU o por login local de respaldo.
2. Si es alumno, se sincroniza al login usando `username`.
3. La API académica devuelve plan, cursos matriculados y carga académica.
4. El alumno solicita retiro temporal, definitivo o de asignatura.
5. Para retiro de asignatura, el alumno selecciona cursos desde `curso_alumno` sincronizado.
6. Director de Escuela revisa y acepta/rechaza.
7. Secretaría General procesa.
8. El sistema marca los cursos como retirados localmente y envía `{ codigo, id_curso_alumno }` al servicio académico.
9. Se guarda auditoría y job de sincronización.

## 5. Verificación rápida en EC2

```bash
cd ~/apps/lamb-tramites
curl http://localhost:39580/api/health
curl http://localhost:39580/api/auth/provider-config
```

Probar sync académico:

```bash
# desde UI: Admin > Configuración > Sincronización académica > Probar
# o desde API con sesión admin usando token local/JWT.
```

Ver jobs:

```bash
docker compose exec -T backend node -e "const {getDb}=require('./database'); const db=getDb(); console.table(db.prepare('select id,solicitud_id,entidad,accion,estado,created_at from oracle_sync_jobs order by id desc limit 20').all())"
```
