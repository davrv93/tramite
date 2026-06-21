#!/usr/bin/env bash
set -euo pipefail

# Despliegue UPeU DEV: requiere OAUTH2_CLIENT_SECRET si el cliente dev tiene secret.

export AUTH_MODE=oauth2_password
export AUTH_LOCAL_FALLBACK=${AUTH_LOCAL_FALLBACK:-0}
export OAUTH2_LOGIN_FLOW=password
export OAUTH2_CLIENT_AUTH_STYLE=form
export OAUTH2_ISSUER=https://oauth-dev.upeu.edu.pe
export OAUTH2_BASE_URL=https://oauth-dev.upeu.edu.pe
export OAUTH2_AUTHORIZATION_URL=https://oauth-dev.upeu.edu.pe/oauth/authorize
export OAUTH2_TOKEN_URL=https://oauth-dev.upeu.edu.pe/o/token/
export OAUTH2_USERINFO_URL=${OAUTH2_USERINFO_URL:-}
export OAUTH2_INTROSPECT_URL=https://oauth-dev.upeu.edu.pe/oauth/introspect/
export OAUTH2_CLIENT_ID=${OAUTH2_CLIENT_ID:-lWYgmSSkYFFP6Dd6o37wfjEqLWxJdSdLBp7BrHDr}
export OAUTH2_CLIENT_SECRET=${OAUTH2_CLIENT_SECRET:-}

export ACADEMIC_SYNC_SOURCE=api
export ACADEMIC_SYNC_ON_LOGIN=1
export ACADEMIC_PUSH_ON_WITHDRAWAL=1
export ACADEMIC_API_BASE_URL=https://www.upeu.dev/lamb-academic/backs/resources
export ACADEMIC_API_CONTRACT=lamb_tramites
export ACADEMIC_API_AUTH_SCHEME=raw
export ACADEMIC_API_STATIC_TOKEN=${ACADEMIC_API_STATIC_TOKEN:-}
export ACADEMIC_API_STUDENT_ENDPOINT=/api/lamb-tramites/student-academic-info
export ACADEMIC_API_COURSES_ENDPOINT=/api/lamb-tramites/student-academic-info
export ACADEMIC_API_WITHDRAWAL_ENDPOINT=/api/lamb-tramites/withdraw-courses

if [ -z "$OAUTH2_CLIENT_SECRET" ]; then
  echo "Falta OAUTH2_CLIENT_SECRET"
  exit 1
fi
if [ -z "$ACADEMIC_API_STATIC_TOKEN" ]; then
  echo "Falta ACADEMIC_API_STATIC_TOKEN"
  exit 1
fi

PEM=${PEM:-$HOME/Downloads/cur.pem} bash scripts/deploy_ec2.sh ${1:-18.223.188.232} ${2:-ubuntu}
