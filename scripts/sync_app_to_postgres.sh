#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
set -a
[ -f .env ] && . ./.env
set +a
docker compose exec -T backend node - <<'NODE'
const { getDb } = require('./database')
const mirror = require('./postgresAppMirror')
const db = getDb()
mirror.syncNow(db).then(r => {
  console.log(JSON.stringify(r, null, 2))
  process.exit(r && r.error ? 1 : 0)
}).catch(e => {
  console.error(e)
  process.exit(1)
})
NODE
