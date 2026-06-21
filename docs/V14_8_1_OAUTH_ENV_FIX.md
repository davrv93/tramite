# V14.8.1 - Fix OAuth env en contenedor

Esta versión corrige que Docker Compose no estaba pasando al backend algunas variables críticas del login OAuth:

- `AUTH_LOCAL_FALLBACK`
- `OAUTH2_LOGIN_FLOW`
- `OAUTH2_CLIENT_AUTH_STYLE`
- `OAUTH2_SCOPES`
- `OAUTH2_PASSWORD_GRANT_TYPE`

El síntoma era que, aunque el `.env` decía `AUTH_MODE=oauth2_password`, el backend podía caer al login local y devolver `Credenciales incorrectas`.

## Verificación rápida en EC2

```bash
cd ~/apps/lamb-tramites

docker compose exec backend env | grep -E "AUTH_MODE|AUTH_LOCAL_FALLBACK|OAUTH2"

curl http://localhost:39580/api/auth/provider-config
```

Debe indicar:

```txt
AUTH_MODE=oauth2_password
AUTH_LOCAL_FALLBACK=0
OAUTH2_TOKEN_URL=https://oauth.upeu.edu.pe/oauth/token/
```

Y en logs del backend debe aparecer:

```txt
[auth] mode=oauth2_password login_flow=password fallback=0 token_url=https://oauth.upeu.edu.pe/oauth/token/ client_id=configurado
```
