#!/usr/bin/env bash
set -euo pipefail

# Completa los secretos antes de ejecutar.
export AUTH_MODE=oauth2
export OAUTH2_ISSUER="https://oauth-dev.upeu.edu.pe"
export OAUTH2_AUTHORIZATION_URL="https://oauth-dev.upeu.edu.pe/oauth/authorize"
export OAUTH2_TOKEN_URL="https://oauth-dev.upeu.edu.pe/oauth/token"
export OAUTH2_USERINFO_URL="https://oauth-dev.upeu.edu.pe/api/user"
export OAUTH2_INTROSPECT_URL="https://oauth-dev.upeu.edu.pe/oauth/introspect/"
export OAUTH2_CLIENT_ID="lWYgmSSkYFFP6Dd6o37wfjEqLWxJdSdLBp7BrHDr"
export OAUTH2_CLIENT_SECRET="${OAUTH2_CLIENT_SECRET:?Define OAUTH2_CLIENT_SECRET}"
export OAUTH2_REDIRECT_URI="http://18.223.188.232:39580/oauth2/callback"

export ACADEMIC_API_BASE_URL="https://www.upeu.dev/lamb-academic/backs/resources"
export ACADEMIC_API_CONTRACT="lamb_tramites"
export ACADEMIC_API_AUTH_SCHEME="raw"
export ACADEMIC_API_STUDENT_ENDPOINT="/api/lamb-tramites/student-academic-info"
export ACADEMIC_API_COURSES_ENDPOINT="/api/lamb-tramites/student-academic-info"
export ACADEMIC_API_WITHDRAWAL_ENDPOINT="/api/lamb-tramites/withdraw-courses"
export ACADEMIC_API_STATIC_TOKEN="${ACADEMIC_API_STATIC_TOKEN:?Define ACADEMIC_API_STATIC_TOKEN}"

PEM=${PEM:-$HOME/Downloads/cur.pem} bash scripts/deploy_ec2.sh 18.223.188.232 ubuntu
