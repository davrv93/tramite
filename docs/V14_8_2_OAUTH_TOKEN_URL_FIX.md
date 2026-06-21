# V14.8.2 - Fix OAuth token URL UPeU

Correcciones:

- El backend ya no usa `/o/token` como fallback para UPeU PROD.
- `OAUTH2_TOKEN_URL` se respeta de forma estricta.
- El endpoint por defecto para UPeU PROD queda como `https://oauth.upeu.edu.pe/oauth/token/`.
- `client_id` y `client_secret` se envían en `application/x-www-form-urlencoded` cuando `OAUTH2_CLIENT_AUTH_STYLE=form`.
- Se aplica `trim()` a variables sensibles para evitar errores por espacios/saltos de línea en `.env`.
- El mensaje de error ahora muestra la URL real usada por el backend.
- Se agregó `scripts/test_oauth_from_backend_env.sh` para probar OAuth desde dentro del contenedor backend con las mismas variables de entorno que usa la app.

Validación:

```bash
cd ~/apps/lamb-tramites
curl http://localhost:39580/api/auth/provider-config
OAUTH_TEST_USERNAME=usuario OAUTH_TEST_PASSWORD='clave' bash scripts/test_oauth_from_backend_env.sh
```

Si el test devuelve `access_token`, el login de la app debe funcionar con el mismo usuario y contraseña.
