# V14.7 - Login OAuth por `/o/token` con usuario institucional

## Objetivo

Esta versión cambia el login para que el usuario ingrese con **usuario institucional** y contraseña. El backend de LAMB Trámites valida esas credenciales contra el OAuth UPeU usando el endpoint de token.

El frontend ya no exige correo institucional para iniciar sesión.

## Flujo de autenticación

1. El usuario escribe su usuario, por ejemplo `marioccallo`.
2. LAMB Trámites envía al backend `/api/auth/login`:

```json
{
  "username": "marioccallo",
  "password": "********"
}
```

3. El backend llama al OAuth institucional:

```txt
POST {OAUTH2_TOKEN_URL}
Content-Type: application/x-www-form-urlencoded
```

Payload:

```txt
grant_type=password
username=<usuario>
password=<password>
client_id=<OAUTH2_CLIENT_ID>
client_secret=<OAUTH2_CLIENT_SECRET>
```

4. Si OAuth devuelve `access_token`, LAMB Trámites crea/actualiza el usuario local mínimo y genera su token interno JWT.
5. Si el usuario es estudiante, se ejecuta sincronización académica al login.
6. Las pantallas internas consumen `/api/...` por proxy same-origin.

## Variables principales

```env
AUTH_MODE=oauth2_password
OAUTH2_BASE_URL=https://oauth-dev.upeu.edu.pe
OAUTH2_TOKEN_URL=https://oauth-dev.upeu.edu.pe/o/token
OAUTH2_CLIENT_ID=<client-id>
OAUTH2_CLIENT_SECRET=<client-secret>
OAUTH2_LOGIN_FLOW=password
OAUTH2_CLIENT_AUTH_STYLE=form
AUTH_LOCAL_FALLBACK=1
```

`AUTH_LOCAL_FALLBACK=1` permite que usuarios seed/admin sigan entrando si OAuth no responde. Para producción estricta puede usarse:

```env
AUTH_LOCAL_FALLBACK=0
```

## API académica integrada

Al iniciar sesión, para estudiantes, el sistema intenta consultar:

```txt
POST {ACADEMIC_API_BASE_URL}/api/lamb-tramites/student-academic-info
Authorization: <ACADEMIC_API_STATIC_TOKEN>
Content-Type: application/json

{ "username": "marioccallo" }
```

Para retiro de cursos:

```txt
POST {ACADEMIC_API_BASE_URL}/api/lamb-tramites/withdraw-courses
Authorization: <ACADEMIC_API_STATIC_TOKEN>
Content-Type: application/json

{ "codigo": "201912345", "id_curso_alumno": [111,222,333] }
```

## Corrección de 401 iniciales

El frontend evita disparar refresh token cuando no hay sesión válida. También evita bucles contra `/auth/refresh`.

## Deploy sugerido DEV

```bash
AUTH_MODE=oauth2_password \
OAUTH2_TOKEN_URL=https://oauth-dev.upeu.edu.pe/o/token \
OAUTH2_CLIENT_ID=<client-id-dev> \
OAUTH2_CLIENT_SECRET=<client-secret-dev> \
ACADEMIC_API_BASE_URL=https://www.upeu.dev/lamb-academic/backs/resources \
ACADEMIC_API_STATIC_TOKEN=<token-api-academica> \
PEM=$HOME/Downloads/cur.pem \
bash scripts/deploy_ec2.sh 18.223.188.232 ubuntu
```

## Deploy sugerido PROD

```bash
AUTH_MODE=oauth2_password \
OAUTH2_TOKEN_URL=https://oauth.upeu.edu.pe/o/token \
OAUTH2_CLIENT_ID=<client-id-prod> \
OAUTH2_CLIENT_SECRET=<client-secret-prod> \
ACADEMIC_API_BASE_URL=https://api-lamb-academic.upeu.edu.pe/resources \
ACADEMIC_API_STATIC_TOKEN=<token-api-academica> \
AUTH_LOCAL_FALLBACK=0 \
PEM=$HOME/Downloads/cur.pem \
bash scripts/deploy_ec2.sh <IP_O_DNS_PROD> ubuntu
```

