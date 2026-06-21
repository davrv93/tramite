#!/usr/bin/env bash
set -euo pipefail
cd "${APP_DIR:-/home/ubuntu/apps/lamb-tramites}"

echo "==> Reparando columnas faltantes en SQLite operativo..."
docker compose exec -T backend node <<'NODE'
const Database = require('better-sqlite3')
const db = new Database(process.env.DB_PATH || '/data/lamb_tramites.sqlite')
function col(table, name, def) {
  const exists = db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === name)
  if (!exists) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`)
    console.log(`+ ${table}.${name}`)
  } else {
    console.log(`= ${table}.${name}`)
  }
}
col('estudiantes','username_academico','TEXT')
col('estudiantes','id_persona','INTEGER')
col('estudiantes','id_plan_programa','INTEGER')
col('estudiantes','created_at',"TEXT DEFAULT (datetime('now'))")
col('estudiantes','updated_at',"TEXT DEFAULT (datetime('now'))")
col('usuarios','external_auth_provider','TEXT')
col('usuarios','external_username','TEXT')
col('usuarios','external_payload_json','TEXT')
console.table(db.prepare('PRAGMA table_info(estudiantes)').all().map(c => ({ name:c.name, type:c.type })))
NODE

echo "==> Reiniciando backend..."
docker compose restart backend
sleep 5
docker compose ps
curl -s http://localhost:39580/api/health || true
