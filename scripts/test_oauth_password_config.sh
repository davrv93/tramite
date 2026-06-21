#!/usr/bin/env bash
set -euo pipefail

# Prueba directa del endpoint OAuth password grant configurado en .env o variables de entorno.
# Uso: USERNAME=davidroncal PASSWORD='clave' bash scripts/test_oauth_password_config.sh

APP_DIR=${APP_DIR:-/home/ubuntu/apps/lamb-tramites}
[ -f "$APP_DIR/.env" ] && set -a && . "$APP_DIR/.env" && set +a || true

USERNAME=${USERNAME:-}
PASSWORD=${PASSWORD:-}
if [ -z "$USERNAME" ] || [ -z "$PASSWORD" ]; then
  echo "Uso: USERNAME=usuario PASSWORD='clave' bash scripts/test_oauth_password_config.sh"
  exit 1
fi

TOKEN_URL=${OAUTH2_TOKEN_URL:-https://oauth.upeu.edu.pe/oauth/token/}
CLIENT_ID=${OAUTH2_CLIENT_ID:-}
CLIENT_SECRET=${OAUTH2_CLIENT_SECRET:-}
if [ -z "$CLIENT_ID" ] || [ -z "$CLIENT_SECRET" ]; then
  echo "Faltan OAUTH2_CLIENT_ID/OAUTH2_CLIENT_SECRET"
  exit 1
fi

curl -i -X POST "$TOKEN_URL"   -H "Content-Type: application/x-www-form-urlencoded"   --data-urlencode "grant_type=password"   --data-urlencode "username=$USERNAME"   --data-urlencode "password=$PASSWORD"   --data-urlencode "client_id=$CLIENT_ID"   --data-urlencode "client_secret=$CLIENT_SECRET"
