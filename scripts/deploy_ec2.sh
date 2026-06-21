#!/usr/bin/env bash
set -euo pipefail

# Uso:
#   bash scripts/deploy_ec2.sh <EC2_PUBLIC_IP_O_DNS> [usuario]
# Ejemplo:
#   bash scripts/deploy_ec2.sh 18.191.127.254 ubuntu
#
# Nota importante:
#   El frontend se despliega PRECOMPILADO. EC2 no ejecuta instalacion npm para el frontend.
#   Por defecto NO reconstruye el frontend y usa frontend/dist incluido.
#   Para reconstruir localmente: SKIP_LOCAL_FRONTEND_BUILD=0 bash scripts/deploy_ec2.sh <host>

HOST=${1:-18.223.188.232}
REMOTE_USER=${2:-ubuntu}
PEM=${PEM:-$HOME/Downloads/cur.pem}
APP_DIR=${APP_DIR:-/home/${REMOTE_USER}/apps/lamb-tramites}
APP_PORT=${APP_PORT:-48791}
API_PORT=${API_PORT:-48792}
APP_COMPAT_PORT=${APP_COMPAT_PORT:-39580}
API_COMPAT_PORT=${API_COMPAT_PORT:-39581}
MINIO_API_PORT=${MINIO_API_PORT:-48793}
MINIO_CONSOLE_PORT=${MINIO_CONSOLE_PORT:-48794}
MINIO_ROOT_USER=${MINIO_ROOT_USER:-lambadmin}
MINIO_ROOT_PASSWORD=${MINIO_ROOT_PASSWORD:-lambadmin123}
PROJECT_NAME=${PROJECT_NAME:-lamb-tramites-upeu}
POSTGRES_PORT=${POSTGRES_PORT:-48795}
POSTGRES_DB=${POSTGRES_DB:-lamb_tramites}
POSTGRES_USER=${POSTGRES_USER:-lamb_user}
POSTGRES_PASSWORD=${POSTGRES_PASSWORD:-lamb_pg_2026}
AUTH_MODE=${AUTH_MODE:-oauth2_password}
OAUTH2_ISSUER=${OAUTH2_ISSUER:-https://oauth.upeu.edu.pe}
OAUTH2_BASE_URL=${OAUTH2_BASE_URL:-https://oauth.upeu.edu.pe}
OAUTH2_AUTHORIZATION_URL=${OAUTH2_AUTHORIZATION_URL:-https://oauth.upeu.edu.pe/oauth/authorize}
OAUTH2_TOKEN_URL=${OAUTH2_TOKEN_URL:-https://oauth.upeu.edu.pe/oauth/token/}
OAUTH2_USERINFO_URL=${OAUTH2_USERINFO_URL:-}
OAUTH2_INTROSPECT_URL=${OAUTH2_INTROSPECT_URL:-https://oauth.upeu.edu.pe/oauth/introspect/}
OAUTH2_CLIENT_ID=${OAUTH2_CLIENT_ID:-bOeewfJj22h6VJBPYecYeigVfHlhSWgjtcBhztyI}
OAUTH2_CLIENT_SECRET=${OAUTH2_CLIENT_SECRET:-}
OAUTH2_REDIRECT_URI=${OAUTH2_REDIRECT_URI:-http://${HOST}:${APP_COMPAT_PORT}/oauth2/callback}
OAUTH2_SCOPES=${OAUTH2_SCOPES:-}
OAUTH2_LOGIN_FLOW=${OAUTH2_LOGIN_FLOW:-password}
OAUTH2_CLIENT_AUTH_STYLE=${OAUTH2_CLIENT_AUTH_STYLE:-form}
AUTH_LOCAL_FALLBACK=${AUTH_LOCAL_FALLBACK:-0}
ACADEMIC_API_BASE_URL=${ACADEMIC_API_BASE_URL:-https://api-lamb-academic.upeu.edu.pe/resources}
ACADEMIC_API_STATIC_TOKEN=${ACADEMIC_API_STATIC_TOKEN:-}
ACADEMIC_API_CONTRACT=${ACADEMIC_API_CONTRACT:-lamb_tramites}
ACADEMIC_API_AUTH_SCHEME=${ACADEMIC_API_AUTH_SCHEME:-raw}
ACADEMIC_API_STUDENT_ENDPOINT=${ACADEMIC_API_STUDENT_ENDPOINT:-/api/lamb-tramites/student-academic-info}
ACADEMIC_API_COURSES_ENDPOINT=${ACADEMIC_API_COURSES_ENDPOINT:-/api/lamb-tramites/student-academic-info}
ACADEMIC_API_WITHDRAWAL_ENDPOINT=${ACADEMIC_API_WITHDRAWAL_ENDPOINT:-/api/lamb-tramites/withdraw-courses}
SECRET_SYSTEM_KEY=${SECRET_SYSTEM_KEY:-LAMB-2026-CONTROL}
SKIP_LOCAL_FRONTEND_BUILD=${SKIP_LOCAL_FRONTEND_BUILD:-1}

if [ ! -f "$PEM" ]; then
  echo "No encuentro el PEM en: $PEM"
  echo "Puedes indicar otro con: PEM=/ruta/cur.pem bash scripts/deploy_ec2.sh <host>"
  exit 1
fi

chmod 600 "$PEM"

ROOT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
TMP_TGZ=$(mktemp -t lamb-tramites.XXXXXX.tar.gz)

cleanup() { rm -f "$TMP_TGZ"; }
trap cleanup EXIT

cd "$ROOT_DIR"

if [ "$SKIP_LOCAL_FRONTEND_BUILD" != "1" ]; then
  if command -v npm >/dev/null 2>&1; then
    echo "Construyendo frontend localmente solo porque SKIP_LOCAL_FRONTEND_BUILD=0..."
    (
      cd frontend
      npm install --no-package-lock --no-audit --no-fund --legacy-peer-deps
      VITE_API_URL=/api npm run build
    )
  else
    echo "npm no esta disponible localmente; usando frontend/dist incluido en el proyecto."
  fi
fi

if [ ! -f frontend/dist/index.html ]; then
  echo "No existe frontend/dist/index.html. No se puede desplegar en modo precompilado."
  echo "Solucion: instala Node/npm localmente y ejecuta: cd frontend && npm install --no-package-lock && npm run build"
  echo "O ejecuta el despliegue con un ZIP que ya incluya frontend/dist."
  exit 1
fi

echo "Empaquetando proyecto con frontend/dist incluido..."
tar \
  --exclude='.git' \
  --exclude='node_modules' \
  --exclude='frontend/node_modules' \
  --exclude='backend/node_modules' \
  --exclude='*.sqlite' \
  --exclude='*.sqlite-*' \
  -czf "$TMP_TGZ" .

echo "Copiando a ${REMOTE_USER}@${HOST}:${APP_DIR} ..."
ssh -i "$PEM" -o StrictHostKeyChecking=accept-new "${REMOTE_USER}@${HOST}" "mkdir -p '${APP_DIR}'"
scp -i "$PEM" "$TMP_TGZ" "${REMOTE_USER}@${HOST}:/tmp/lamb-tramites.tar.gz"

# Intento opcional de abrir Security Group con AWS CLI local. Si no existe o no tiene permisos, no detiene el despliegue.
if command -v aws >/dev/null 2>&1; then
  echo "Intentando detectar Security Group para abrir puertos ${APP_PORT}, ${API_PORT}, ${APP_COMPAT_PORT}, ${API_COMPAT_PORT}..."
  INSTANCE_ID=$(ssh -i "$PEM" -o StrictHostKeyChecking=accept-new "${REMOTE_USER}@${HOST}" "TOKEN=\$(curl -sX PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60' || true); curl -s -H \"X-aws-ec2-metadata-token: \$TOKEN\" http://169.254.169.254/latest/meta-data/instance-id || true" || true)
  REGION=$(ssh -i "$PEM" -o StrictHostKeyChecking=accept-new "${REMOTE_USER}@${HOST}" "TOKEN=\$(curl -sX PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60' || true); DOC=\$(curl -s -H \"X-aws-ec2-metadata-token: \$TOKEN\" http://169.254.169.254/latest/dynamic/instance-identity/document || true); echo \"\$DOC\" | sed -n 's/.*\"region\"[ ]*:[ ]*\"\([^\"]*\)\".*/\1/p'" || true)
  if [ -n "${INSTANCE_ID:-}" ] && [ -n "${REGION:-}" ]; then
    SG_IDS=$(aws ec2 describe-instances --instance-ids "$INSTANCE_ID" --region "$REGION" --query 'Reservations[0].Instances[0].SecurityGroups[].GroupId' --output text 2>/dev/null || true)
    for SG in $SG_IDS; do
      for PORT in "$APP_PORT" "$API_PORT" "$APP_COMPAT_PORT" "$API_COMPAT_PORT" "$MINIO_API_PORT" "$MINIO_CONSOLE_PORT" "$POSTGRES_PORT"; do
        aws ec2 authorize-security-group-ingress --region "$REGION" --group-id "$SG" --protocol tcp --port "$PORT" --cidr 0.0.0.0/0 >/dev/null 2>&1 || true
      done
    done
    if [ -n "${SG_IDS:-}" ]; then
      echo "Security Group revisado: $SG_IDS"
    fi
  else
    echo "No se pudo detectar instance-id/region para abrir Security Group automaticamente."
  fi
else
  echo "AWS CLI no esta instalado/configurado localmente; se abrira firewall del servidor y se mostrara aviso de Security Group."
fi

echo "Instalando Docker, abriendo firewall local y arrancando contenedores..."
ssh -i "$PEM" -o StrictHostKeyChecking=accept-new "${REMOTE_USER}@${HOST}" bash <<REMOTE
set -euo pipefail
APP_DIR='${APP_DIR}'
APP_PORT='${APP_PORT}'
API_PORT='${API_PORT}'
APP_COMPAT_PORT='${APP_COMPAT_PORT}'
API_COMPAT_PORT='${API_COMPAT_PORT}'
MINIO_API_PORT='${MINIO_API_PORT}'
MINIO_CONSOLE_PORT='${MINIO_CONSOLE_PORT}'
MINIO_ROOT_USER='${MINIO_ROOT_USER}'
MINIO_ROOT_PASSWORD='${MINIO_ROOT_PASSWORD}'
PROJECT_NAME='${PROJECT_NAME}'
POSTGRES_PORT='${POSTGRES_PORT}'
POSTGRES_DB='${POSTGRES_DB}'
POSTGRES_USER='${POSTGRES_USER}'
POSTGRES_PASSWORD='${POSTGRES_PASSWORD}'
AUTH_MODE='${AUTH_MODE}'
OAUTH2_ISSUER='${OAUTH2_ISSUER}'
OAUTH2_BASE_URL='${OAUTH2_BASE_URL}'
OAUTH2_AUTHORIZATION_URL='${OAUTH2_AUTHORIZATION_URL}'
OAUTH2_TOKEN_URL='${OAUTH2_TOKEN_URL}'
OAUTH2_USERINFO_URL='${OAUTH2_USERINFO_URL}'
OAUTH2_INTROSPECT_URL='${OAUTH2_INTROSPECT_URL}'
OAUTH2_CLIENT_ID='${OAUTH2_CLIENT_ID}'
OAUTH2_CLIENT_SECRET='${OAUTH2_CLIENT_SECRET}'
OAUTH2_REDIRECT_URI='${OAUTH2_REDIRECT_URI}'
OAUTH2_SCOPES='${OAUTH2_SCOPES}'
OAUTH2_LOGIN_FLOW='${OAUTH2_LOGIN_FLOW}'
OAUTH2_CLIENT_AUTH_STYLE='${OAUTH2_CLIENT_AUTH_STYLE}'
AUTH_LOCAL_FALLBACK='${AUTH_LOCAL_FALLBACK}'
ACADEMIC_API_BASE_URL='${ACADEMIC_API_BASE_URL}'
ACADEMIC_API_STATIC_TOKEN='${ACADEMIC_API_STATIC_TOKEN}'
ACADEMIC_API_CONTRACT='${ACADEMIC_API_CONTRACT}'
ACADEMIC_API_AUTH_SCHEME='${ACADEMIC_API_AUTH_SCHEME}'
ACADEMIC_API_STUDENT_ENDPOINT='${ACADEMIC_API_STUDENT_ENDPOINT}'
ACADEMIC_API_COURSES_ENDPOINT='${ACADEMIC_API_COURSES_ENDPOINT}'
ACADEMIC_API_WITHDRAWAL_ENDPOINT='${ACADEMIC_API_WITHDRAWAL_ENDPOINT}'

sudo apt-get update -y
sudo apt-get install -y ca-certificates curl gnupg lsb-release tar ufw

if ! command -v docker >/dev/null 2>&1; then
  sudo install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  sudo chmod a+r /etc/apt/keyrings/docker.gpg
  . /etc/os-release
  echo "deb [arch=\$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \${VERSION_CODENAME} stable" | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
  sudo apt-get update -y
  sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi

sudo usermod -aG docker "${REMOTE_USER}" || true
sudo systemctl enable docker
sudo systemctl start docker

sudo ufw allow OpenSSH || true
sudo ufw allow "${APP_PORT}/tcp" || true
sudo ufw allow "${API_PORT}/tcp" || true
sudo ufw allow "${APP_COMPAT_PORT}/tcp" || true
sudo ufw allow "${API_COMPAT_PORT}/tcp" || true
sudo ufw allow "${MINIO_API_PORT}/tcp" || true
sudo ufw allow "${MINIO_CONSOLE_PORT}/tcp" || true
sudo ufw allow "${POSTGRES_PORT}/tcp" || true
sudo ufw --force enable || true

mkdir -p "\$APP_DIR"
tar -xzf /tmp/lamb-tramites.tar.gz -C "\$APP_DIR"
cd "\$APP_DIR"

cat > .env <<ENVEOF
APP_PORT=${APP_PORT}
API_PORT=${API_PORT}
APP_COMPAT_PORT=${APP_COMPAT_PORT}
API_COMPAT_PORT=${API_COMPAT_PORT}
VITE_API_URL=/api
PUBLIC_BASE_URL=http://${HOST}:${APP_PORT}
CORS_ORIGINS=http://${HOST}:${APP_PORT},http://${HOST}:${APP_COMPAT_PORT},http://localhost:${APP_PORT},http://localhost:${APP_COMPAT_PORT}
STORAGE_PROVIDER=minio
MINIO_BUCKET=lamb-tramites
MINIO_API_PORT=${MINIO_API_PORT}
MINIO_CONSOLE_PORT=${MINIO_CONSOLE_PORT}
MINIO_ROOT_USER=${MINIO_ROOT_USER}
MINIO_ROOT_PASSWORD=${MINIO_ROOT_PASSWORD}
POSTGRES_PORT=${POSTGRES_PORT}
POSTGRES_DB=${POSTGRES_DB}
POSTGRES_USER=${POSTGRES_USER}
POSTGRES_PASSWORD=${POSTGRES_PASSWORD}
DATABASE_ENGINE=postgres
POSTGRES_ACADEMIC_ENABLED=1
AUTH_MODE=${AUTH_MODE}
OAUTH2_ISSUER=${OAUTH2_ISSUER}
OAUTH2_BASE_URL=${OAUTH2_BASE_URL}
OAUTH2_AUTHORIZATION_URL=${OAUTH2_AUTHORIZATION_URL}
OAUTH2_TOKEN_URL=${OAUTH2_TOKEN_URL}
OAUTH2_USERINFO_URL=${OAUTH2_USERINFO_URL}
OAUTH2_INTROSPECT_URL=${OAUTH2_INTROSPECT_URL}
OAUTH2_CLIENT_ID=${OAUTH2_CLIENT_ID}
OAUTH2_CLIENT_SECRET=${OAUTH2_CLIENT_SECRET}
OAUTH2_REDIRECT_URI=${OAUTH2_REDIRECT_URI}
OAUTH2_SCOPES=${OAUTH2_SCOPES}
OAUTH2_LOGIN_FLOW=${OAUTH2_LOGIN_FLOW}
OAUTH2_CLIENT_AUTH_STYLE=${OAUTH2_CLIENT_AUTH_STYLE}
AUTH_LOCAL_FALLBACK=${AUTH_LOCAL_FALLBACK}
CUSTOM_AUTH_LOGIN_URL=${CUSTOM_AUTH_LOGIN_URL:-}
CUSTOM_AUTH_ME_URL=${CUSTOM_AUTH_ME_URL:-}
CUSTOM_AUTH_TOKEN=${CUSTOM_AUTH_TOKEN:-}
ACADEMIC_SYNC_SOURCE=api
ACADEMIC_API_BASE_URL=${ACADEMIC_API_BASE_URL}
ACADEMIC_API_STATIC_TOKEN=${ACADEMIC_API_STATIC_TOKEN}
ACADEMIC_API_CONTRACT=${ACADEMIC_API_CONTRACT}
ACADEMIC_API_AUTH_SCHEME=${ACADEMIC_API_AUTH_SCHEME}
ACADEMIC_API_STUDENT_ENDPOINT=${ACADEMIC_API_STUDENT_ENDPOINT}
ACADEMIC_API_COURSES_ENDPOINT=${ACADEMIC_API_COURSES_ENDPOINT}
ACADEMIC_API_WITHDRAWAL_ENDPOINT=${ACADEMIC_API_WITHDRAWAL_ENDPOINT}
SECRET_SYSTEM_KEY=${SECRET_SYSTEM_KEY}
COMPOSE_PROJECT_NAME=${PROJECT_NAME}
SECRET_SYSTEM_KEY=${SECRET_SYSTEM_KEY:-LAMB-2026-CONTROL}
JWT_SECRET=${JWT_SECRET:-LAMB-TRAMITES-$(date +%s)-CHANGE-ME}
JWT_EXPIRES_SECONDS=28800
JWT_REFRESH_SECONDS=604800
SMTP_HOST=${SMTP_HOST:-}
SMTP_PORT=${SMTP_PORT:-587}
SMTP_SECURE=${SMTP_SECURE:-false}
SMTP_USER=${SMTP_USER:-}
SMTP_PASS=${SMTP_PASS:-}
SMTP_FROM=${SMTP_FROM:-no-reply@lamb.edu.pe}
RECOVERY_EXPOSE_TOKEN=${RECOVERY_EXPOSE_TOKEN:-1}
ENVEOF

export COMPOSE_BAKE=false
export COMPOSE_PARALLEL_LIMIT=1
export DOCKER_BUILDKIT=1

docker compose down --remove-orphans || true
# El frontend usa Dockerfile precompilado y NO ejecuta npm install en EC2.
docker compose build --progress=plain
docker compose up -d
sleep 8
bash scripts/sync_app_to_postgres.sh || true

echo ""
echo "Despliegue finalizado en http://${HOST}:${APP_PORT}"
echo "Compatibilidad puerto anterior: http://${HOST}:${APP_COMPAT_PORT}"
echo "Health API: http://${HOST}:${API_PORT}/api/health"
echo "Health API compat: http://${HOST}:${API_COMPAT_PORT}/api/health"
echo "MinIO Console: http://${HOST}:${MINIO_CONSOLE_PORT}  (${MINIO_ROOT_USER} / ${MINIO_ROOT_PASSWORD})"
echo "PostgreSQL externo opcional: ${HOST}:${POSTGRES_PORT}  (${POSTGRES_DB} / ${POSTGRES_USER})"
echo "Ruta secreta: http://${HOST}:${APP_PORT}/lamb-control-2026  (SECRET_SYSTEM_KEY=${SECRET_SYSTEM_KEY})"
echo "Ruta secreta compat: http://${HOST}:${APP_COMPAT_PORT}/lamb-control-2026"
echo "Credenciales demo:"
echo "  Admin      abel.sangama@upeu.edu.pe / admin123"
echo "  Secretaria nicolle.esquivel@upeu.edu.pe / sec123"
echo "  Alumno     jorge.quispe@upeu.edu.pe / est123"
echo ""
echo "Si no abre desde internet, revisa el Security Group de AWS y permite TCP ${APP_PORT}, ${API_PORT}, ${APP_COMPAT_PORT}, ${API_COMPAT_PORT}, ${MINIO_API_PORT}, ${MINIO_CONSOLE_PORT} y ${POSTGRES_PORT}."
echo "Sync academico manual: cd ${APP_DIR} && bash scripts/academic_sync_worker.sh"
echo "Cron sync academico: cd ${APP_DIR} && bash scripts/install_academic_sync_cron.sh"
REMOTE
