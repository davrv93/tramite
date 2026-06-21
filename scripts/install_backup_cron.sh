#!/usr/bin/env bash
set -euo pipefail
APP_DIR=${APP_DIR:-/home/ubuntu/apps/lamb-tramites}
CRON_FILE=/tmp/lamb_tramites_backup_cron
cat > "$CRON_FILE" <<CRON
# Backups Lamb Trámites - PostgreSQL/SQLite/MinIO
10 2 * * * cd $APP_DIR && bash scripts/backup_postgres.sh >> $APP_DIR/backups/backup.log 2>&1
15 2 * * * cd $APP_DIR && bash scripts/backup_db.sh >> $APP_DIR/backups/backup.log 2>&1
25 2 * * * cd $APP_DIR && bash scripts/backup_minio.sh >> $APP_DIR/backups/backup.log 2>&1
CRON
crontab "$CRON_FILE"
rm -f "$CRON_FILE"
echo "Cron de backups instalado para $APP_DIR"
