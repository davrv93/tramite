#!/usr/bin/env bash
set -euo pipefail
APP_DIR=${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}
CRON_EXPR=${CRON_EXPR:-"*/5 * * * *"}
JOB="${CRON_EXPR} cd ${APP_DIR} && APP_DIR=${APP_DIR} bash scripts/academic_sync_worker.sh >> ${APP_DIR}/academic_sync_worker.log 2>&1"
( crontab -l 2>/dev/null | grep -v 'academic_sync_worker.sh' || true; echo "$JOB" ) | crontab -
echo "Cron de sincronizacion academica instalado: $JOB"
