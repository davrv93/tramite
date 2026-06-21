# V14.8 - OAuth UPeU PROD validado + API académica

## Objetivo

Esta versión deja el login usando OAuth UPeU por `grant_type=password` contra:

```txt
https://oauth.upeu.edu.pe/oauth/token/
```

El formulario de login usa **usuario** y contraseña, no correo institucional.

## Configuración aplicada

- `AUTH_MODE=oauth2_password`
- `AUTH_LOCAL_FALLBACK=0`
- `OAUTH2_LOGIN_FLOW=password`
- `OAUTH2_CLIENT_AUTH_STYLE=form`
- `OAUTH2_TOKEN_URL=https://oauth.upeu.edu.pe/oauth/token/`
- API académica PROD: `https://api-lamb-academic.upeu.edu.pe/resources`
- Endpoint de datos académicos: `/api/lamb-tramites/student-academic-info`
- Endpoint de retiro: `/api/lamb-tramites/withdraw-courses`

## Scripts nuevos

```bash
bash scripts/deploy_ec2_oauth_password_upeu_prod.sh 18.223.188.232 ubuntu
```

También existe script DEV:

```bash
OAUTH2_CLIENT_SECRET='...' ACADEMIC_API_STATIC_TOKEN='...'   bash scripts/deploy_ec2_oauth_password_upeu_dev.sh 18.223.188.232 ubuntu
```

## Verificación OAuth directa

En EC2:

```bash
cd ~/apps/lamb-tramites
USERNAME=davidroncal PASSWORD='CAMBIAR' bash scripts/test_oauth_password_config.sh
```

Debe devolver `access_token`.

## Verificación desde Lamb-Trámites

```bash
curl -i -X POST http://localhost:39580/api/auth/login   -H "Content-Type: application/json"   -d '{"username":"davidroncal","password":"CAMBIAR"}'
```

Si OAuth está activo, la respuesta exitosa incluye `token`, `refresh_token`, `user` y `estudiante`.

## Nota operativa

Para producción formal se recomienda mover `OAUTH2_CLIENT_SECRET` y `ACADEMIC_API_STATIC_TOKEN` a Jenkins Credentials, AWS SSM, Vault o variables seguras del servidor.
