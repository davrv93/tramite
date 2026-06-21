const { Pool } = require('pg')

let pool = null
let ready = false
let syncing = false
let pending = false
let lastSync = null
let lastError = null

function enabled() {
  return String(process.env.DATABASE_ENGINE || '').toLowerCase() === 'postgres' || !!process.env.DATABASE_URL
}

function getPool() {
  if (!enabled()) return null
  if (!pool) {
    const connectionString = process.env.DATABASE_URL || `postgres://${process.env.POSTGRES_USER || 'lamb_user'}:${process.env.POSTGRES_PASSWORD || 'lamb_pg_2026'}@${process.env.POSTGRES_HOST || 'postgres'}:${process.env.POSTGRES_PORT || 5432}/${process.env.POSTGRES_DB || 'lamb_tramites'}`
    pool = new Pool({ connectionString })
  }
  return pool
}

function q(name) {
  return '"' + String(name).replace(/"/g, '""') + '"'
}

function pgType(sqliteType, col) {
  const c = String(col || '').toLowerCase()
  const t = String(sqliteType || '').toUpperCase()
  if (c === 'id' || c.startsWith('id_') || c.endsWith('_id') || t.includes('INT')) return 'BIGINT'
  if (t.includes('REAL') || t.includes('DOUBLE') || t.includes('FLOAT') || t.includes('NUMERIC')) return 'NUMERIC'
  return 'TEXT'
}

function sqliteTables(db) {
  return db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r => r.name)
}

function sqliteColumns(db, table) {
  return db.prepare(`PRAGMA table_info(${q(table)})`).all().map(c => ({ name: c.name, type: c.type || 'TEXT', pk: Number(c.pk || 0) }))
}

function normalizeRow(table, row) {
  const out = { ...row }
  if (table === 'solicitudes') {
    out.codigo = row.codigo || row.codigo_solicitud || null
  }
  for (const [k, v] of Object.entries(out)) {
    if (v === undefined) out[k] = null
    else if (typeof v === 'object' && v !== null) out[k] = JSON.stringify(v)
  }
  return out
}

async function ensureTable(client, table, columns) {
  const cols = [...columns]
  if (table === 'solicitudes' && !cols.find(c => c.name === 'codigo')) cols.push({ name:'codigo', type:'TEXT', pk:0 })
  const hasId = cols.some(c => c.name === 'id')
  const defs = cols.map(c => `${q(c.name)} ${pgType(c.type, c.name)}${c.name === 'id' ? ' PRIMARY KEY' : ''}`).join(',\n  ')
  await client.query(`CREATE TABLE IF NOT EXISTS ${q(table)} (\n  ${defs || 'id BIGSERIAL PRIMARY KEY'}\n)`)
  for (const c of cols) {
    await client.query(`ALTER TABLE ${q(table)} ADD COLUMN IF NOT EXISTS ${q(c.name)} ${pgType(c.type, c.name)}`)
  }
  if (table === 'solicitudes') {
    await client.query('CREATE INDEX IF NOT EXISTS idx_pg_solicitudes_codigo ON solicitudes(codigo)')
    await client.query('CREATE INDEX IF NOT EXISTS idx_pg_solicitudes_estado ON solicitudes(estado)')
    await client.query('CREATE INDEX IF NOT EXISTS idx_pg_solicitudes_created_at ON solicitudes(created_at)')
  }
  return hasId
}

async function mirrorTable(client, db, table) {
  const cols = sqliteColumns(db, table)
  if (!cols.length) return { table, rows:0, skipped:true }
  const hasId = await ensureTable(client, table, cols)
  const rows = db.prepare(`SELECT * FROM ${q(table)}`).all().map(r => normalizeRow(table, r))
  if (!rows.length) return { table, rows:0 }
  const colNames = Array.from(new Set(Object.keys(rows[0]).concat(table === 'solicitudes' ? ['codigo'] : [])))
  for (const c of colNames) {
    await client.query(`ALTER TABLE ${q(table)} ADD COLUMN IF NOT EXISTS ${q(c)} TEXT`)
  }
  const placeholders = colNames.map((_, i) => `$${i + 1}`).join(',')
  const updates = colNames.filter(c => c !== 'id').map(c => `${q(c)}=EXCLUDED.${q(c)}`).join(',')
  const sql = hasId
    ? `INSERT INTO ${q(table)} (${colNames.map(q).join(',')}) VALUES (${placeholders}) ON CONFLICT (id) DO UPDATE SET ${updates || 'id=EXCLUDED.id'}`
    : `INSERT INTO ${q(table)} (${colNames.map(q).join(',')}) VALUES (${placeholders})`
  let count = 0
  for (const r of rows) {
    const vals = colNames.map(c => r[c] == null ? null : String(r[c]))
    await client.query(sql, vals)
    count++
  }
  return { table, rows:count }
}

async function syncNow(db) {
  if (!enabled()) return { enabled:false }
  if (syncing) { pending = true; return { enabled:true, queued:true } }
  syncing = true
  pending = false
  const client = await getPool().connect()
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS postgres_app_sync_status (
      id BIGSERIAL PRIMARY KEY,
      synced_at TEXT,
      table_name TEXT,
      row_count BIGINT,
      message TEXT
    )`)
    const tables = sqliteTables(db)
    const result = []
    for (const table of tables) {
      try {
        const r = await mirrorTable(client, db, table)
        result.push(r)
        await client.query('INSERT INTO postgres_app_sync_status(synced_at,table_name,row_count,message) VALUES ($1,$2,$3,$4)', [new Date().toISOString(), table, r.rows || 0, 'ok'])
      } catch (e) {
        result.push({ table, error:e.message })
        await client.query('INSERT INTO postgres_app_sync_status(synced_at,table_name,row_count,message) VALUES ($1,$2,$3,$4)', [new Date().toISOString(), table, 0, e.message])
      }
    }
    lastSync = new Date().toISOString()
    lastError = null
    return { enabled:true, synced_at:lastSync, tables:result.length, result }
  } catch (e) {
    lastError = e.message
    return { enabled:true, error:e.message }
  } finally {
    client.release()
    syncing = false
    if (pending) setTimeout(() => syncNow(db).catch(() => {}), 500)
  }
}

function scheduleSync(db, delay = 750) {
  if (!enabled()) return
  setTimeout(() => syncNow(db).catch(e => { lastError = e.message }), delay)
}

function boot(db) {
  if (!enabled()) return
  setTimeout(() => syncNow(db).catch(e => { lastError = e.message }), 3000)
  setInterval(() => syncNow(db).catch(e => { lastError = e.message }), Number(process.env.POSTGRES_APP_MIRROR_INTERVAL_MS || 15000))
  ready = true
}

async function health() {
  if (!enabled()) return { enabled:false }
  try {
    const r = await getPool().query('select current_database() as database, current_user as user, now() as now')
    return { enabled:true, ready, last_sync:lastSync, last_error:lastError, postgres:r.rows[0] }
  } catch (e) {
    return { enabled:true, ready, last_sync:lastSync, last_error:e.message }
  }
}

module.exports = { boot, syncNow, scheduleSync, health }
