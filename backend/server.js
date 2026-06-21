const express = require('express')
const cors = require('cors')
const bcrypt = require('bcryptjs')
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
let Minio = null
try { Minio = require('minio') } catch (_) { Minio = null }
const { getDb, setupSchema, seedData, backfillSolicitudWorkflow, audit } = require('./database')
const postgresMirror = require('./postgresMirror')
const postgresAppMirror = require('./postgresAppMirror')

// Boot
const db = getDb()
setupSchema(db)
seedData(db)
// applyRuntimeIntegrationDefaults() se ejecuta mas abajo, despues de declarar now() y setConfigValue().
postgresAppMirror.boot(db)

const app = express()

const defaultOrigins = [
  process.env.FRONTEND_URL,
  'http://localhost:39580',
  'http://localhost:39581',
  'http://localhost:5280',
  'http://localhost:5173',
  'http://localhost:3000',
].filter(Boolean)
const extraOrigins = (process.env.CORS_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean)
const allowedOrigins = [...new Set([...defaultOrigins, ...extraOrigins])]

app.use(cors({
  origin(origin, cb) {
    if (!origin || allowedOrigins.includes(origin)) return cb(null, true)
    return cb(null, false)
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Accept'],
}))
app.use(express.json({ limit: '50mb' }))

// Sincroniza cambios del core aplicativo SQLite hacia PostgreSQL mirror.
// Esto permite verificar y consultar tablas como solicitudes desde PostgreSQL, incluso en despliegues existentes.
app.use((req, res, next) => {
  res.on('finish', () => {
    if (['POST','PUT','PATCH','DELETE'].includes(req.method)) postgresAppMirror.scheduleSync(db)
  })
  next()
})

// Helpers
const ok = (res, data) => res.json(data)
const err = (res, msg, code = 400) => res.status(code).json({ message: msg })
const now = () => new Date().toISOString()
const pad = (n, len = 4) => String(n).padStart(len, '0')

const JWT_SECRET = process.env.JWT_SECRET || crypto.createHash('sha256').update(String(process.env.SECRET_SYSTEM_KEY || 'LAMB-2026-CONTROL') + ':jwt').digest('hex')
const JWT_EXPIRES_SECONDS = Number(process.env.JWT_EXPIRES_SECONDS || 60 * 60 * 8)
const JWT_REFRESH_SECONDS = Number(process.env.JWT_REFRESH_SECONDS || 60 * 60 * 24 * 7)

function b64url(input) {
  return Buffer.from(input).toString('base64url')
}
function signJwt(payload, seconds = JWT_EXPIRES_SECONDS) {
  const nowSec = Math.floor(Date.now() / 1000)
  const body = { ...payload, iat: nowSec, exp: nowSec + seconds, jti: payload.jti || crypto.randomBytes(16).toString('hex') }
  const header = { alg: 'HS256', typ: 'JWT' }
  const h = b64url(JSON.stringify(header))
  const p = b64url(JSON.stringify(body))
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(`${h}.${p}`).digest('base64url')
  return `${h}.${p}.${sig}`
}
function verifyJwt(raw) {
  const parts = String(raw || '').split('.')
  if (parts.length !== 3) return null
  const expected = crypto.createHmac('sha256', JWT_SECRET).update(`${parts[0]}.${parts[1]}`).digest('base64url')
  try {
    if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts[2]))) return null
  } catch (_) { return null }
  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))
  if (payload.exp && payload.exp * 1000 < Date.now()) return null
  if (payload.jti) {
    const revoked = db.prepare('SELECT jti FROM auth_revoked_tokens WHERE jti=?').get(payload.jti)
    if (revoked) return null
  }
  return payload
}
function makeToken(user, seconds = JWT_EXPIRES_SECONDS) {
  return signJwt({ id: user.id, email: user.email, rol: user.rol }, seconds)
}
function makeRefreshToken(user) {
  return signJwt({ id: user.id, email: user.email, rol: user.rol, typ: 'refresh' }, JWT_REFRESH_SECONDS)
}

function readToken(req) {
  const h = req.headers.authorization || ''
  if (!h.startsWith('Bearer ')) return null
  const raw = h.slice(7).trim()
  const jwt = verifyJwt(raw)
  if (jwt) return jwt
  // Compatibilidad temporal con tokens base64 de versiones anteriores.
  try {
    const legacy = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))
    if (legacy?.id) return legacy
  } catch (_) {
    try { const legacy = JSON.parse(Buffer.from(raw, 'base64').toString('utf8')); if (legacy?.id) return legacy } catch (__) {}
  }
  return null
}

function userById(id) {
  if (!id) return null
  return db.prepare('SELECT id,nombre,apellidos,email,rol,dni,telefono,cargo,unidad,activo,created_at,updated_at FROM usuarios WHERE id=? AND activo=1').get(id) || null
}

function estudianteByUserId(userId) {
  return db.prepare(`
    SELECT e.*, p.nombre AS programa, p.codigo AS programa_codigo, f.nombre AS facultad
    FROM estudiantes e
    JOIN programas p ON e.programa_id=p.id
    JOIN facultades f ON p.facultad_id=f.id
    WHERE e.usuario_id=? AND e.estado='activo'
    ORDER BY e.id ASC LIMIT 1`).get(userId) || null
}

function currentSession(req) {
  const payload = readToken(req)
  const user = payload ? userById(payload.id) : null
  if (!user) return { user: null, estudiante: null }
  const estudiante = user.rol === 'estudiante' ? estudianteByUserId(user.id) : null
  return { user, estudiante }
}

function requireAuth(req, res, next) {
  const session = currentSession(req)
  if (!session.user) return err(res, 'Sesión inválida o expirada', 401)
  req.session = session
  next()
}

const STAFF_ROLES = ['admin','secretaria','secretaria_general','director_escuela','finanzas','registro_academico','consejo_facultad','consejo_universitario','rectorado']

function isStaff(user) {
  return user && STAFF_ROLES.includes(user.rol)
}

function canManagePayments(user) {
  return user && ['admin','secretaria','secretaria_general','finanzas'].includes(user.rol)
}

function canManageUsers(user) {
  return user && ['admin','secretaria_general'].includes(user.rol)
}

function normalizeBool(v) {
  if (v === true || v === 1 || v === '1') return 1
  if (v === false || v === 0 || v === '0') return 0
  return v
}

function getConfigValue(clave, fallback = null) {
  const row = db.prepare('SELECT valor FROM sistema_config WHERE clave=?').get(clave)
  return row ? row.valor : fallback
}

function setConfigValue(clave, valor, descripcion) {
  db.prepare(`INSERT INTO sistema_config (clave,valor,descripcion,updated_at)
    VALUES (?,?,?,?)
    ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor,descripcion=COALESCE(excluded.descripcion,sistema_config.descripcion),updated_at=excluded.updated_at`)
    .run(clave, String(valor), descripcion || null, now())
}

function applyRuntimeIntegrationDefaults() {
  const defaults = [
    ['academic_api_contract', process.env.ACADEMIC_API_CONTRACT || 'lamb_tramites', 'Contrato de integración académica: generic o lamb_tramites'],
    ['academic_api_auth_scheme', process.env.ACADEMIC_API_AUTH_SCHEME || 'raw', 'Modo de Authorization para API académica: raw o bearer'],
    ['academic_api_static_token', process.env.ACADEMIC_API_STATIC_TOKEN || '', 'Token estático API académica. No mostrar al usuario final.'],
    ['academic_api_base_url', process.env.ACADEMIC_API_BASE_URL || 'https://www.upeu.dev/lamb-academic/backs/resources', 'URL base API académica dev/prod'],
    ['academic_api_student_endpoint', process.env.ACADEMIC_API_STUDENT_ENDPOINT || '/api/lamb-tramites/student-academic-info', 'Endpoint datos académicos alumno. POST { username }'],
    ['academic_api_courses_endpoint', process.env.ACADEMIC_API_COURSES_ENDPOINT || '/api/lamb-tramites/student-academic-info', 'Endpoint cursos alumno. Para contrato LAMB usa el mismo de datos académicos.'],
    ['academic_api_withdrawal_endpoint', process.env.ACADEMIC_API_WITHDRAWAL_ENDPOINT || '/api/lamb-tramites/withdraw-courses', 'Endpoint retiro cursos. POST { codigo, id_curso_alumno }'],
    ['academic_sync_source', process.env.ACADEMIC_SYNC_SOURCE || 'api', 'Origen de datos: api, local o disabled'],
    ['academic_sync_on_login', process.env.ACADEMIC_SYNC_ON_LOGIN || '1', 'Sincroniza datos académicos al iniciar sesión'],
    ['academic_sync_fallback_local', process.env.ACADEMIC_SYNC_FALLBACK_LOCAL || '1', 'Usa tablas locales si API falla'],
    ['academic_sync_push_on_withdrawal', process.env.ACADEMIC_SYNC_PUSH_ON_WITHDRAWAL || '1', 'Empuja retiro a API académica al cerrar trámite'],
  ]
  defaults.forEach(([k,v,d]) => {
    const row = db.prepare('SELECT valor FROM sistema_config WHERE clave=?').get(k)
    const legacyAcademic = (k === 'academic_sync_source' && row?.valor === 'local')
      || (['academic_api_student_endpoint','academic_api_courses_endpoint'].includes(k) && String(row?.valor || '').startsWith('/students'))
      || (k === 'academic_api_withdrawal_endpoint' && String(row?.valor || '') === '/withdrawals/sync')
    if (!row || row.valor === '' || legacyAcademic || process.env[`FORCE_${k.toUpperCase()}`] === '1') {
      setConfigValue(k, v, d)
    }
  })
}


// Aplicar defaults de integracion despues de que now(), getConfigValue() y setConfigValue() ya existen.
applyRuntimeIntegrationDefaults()

// Restaura el rol staff de cuentas privilegiadas que hayan quedado como estudiante
// (p.ej. tras un primer ingreso por OAuth en una BD nueva).
function repairPrivilegedRoles() {
  const raw = getConfigValue('privileged_role_map', process.env.PRIVILEGED_ROLE_MAP || 'abel.sangama@upeu.edu.pe:admin')
  if (!raw) return
  for (const pair of String(raw).split(/[,;\n]+/)) {
    const [keyRaw, rolRaw] = pair.split(':').map(s => (s || '').trim().toLowerCase())
    if (!keyRaw || !rolRaw || !STAFF_ROLES.includes(rolRaw)) continue
    const email = keyRaw.includes('@') ? keyRaw : `${keyRaw}@upeu.edu.pe`
    const u = db.prepare('SELECT id,rol FROM usuarios WHERE lower(email)=? OR lower(COALESCE(external_username,\'\'))=? LIMIT 1').get(email, keyRaw)
    if (u && !STAFF_ROLES.includes(u.rol)) {
      db.prepare('UPDATE usuarios SET rol=?,updated_at=? WHERE id=?').run(rolRaw, now(), u.id)
    }
  }
}
repairPrivilegedRoles()

function systemStatusPayload() {
  const enabled = String(getConfigValue('system_enabled', '1')) === '1'
  const message = getConfigValue('system_disabled_message', 'El sistema se encuentra temporalmente inhabilitado.')
  const updated = db.prepare('SELECT updated_at FROM sistema_config WHERE clave=?').get('system_enabled')
  return { enabled, message, updated_at: updated?.updated_at || null }
}

function isSystemEnabled() {
  return systemStatusPayload().enabled
}

function validSecret(req) {
  const expected = String(process.env.SECRET_SYSTEM_KEY || 'LAMB-2026-CONTROL')
  const provided = String(req.body?.secret || req.query?.secret || req.headers['x-secret-system-key'] || '')
  return expected.length > 0 && provided === expected
}


const UPLOAD_DIR = process.env.UPLOAD_DIR || '/data/uploads'
const STORAGE_PROVIDER = (process.env.STORAGE_PROVIDER || 'local').toLowerCase()
const MINIO_BUCKET = process.env.MINIO_BUCKET || 'lamb-tramites'

let minioClient = null
if (Minio && STORAGE_PROVIDER === 'minio') {
  minioClient = new Minio.Client({
    endPoint: process.env.MINIO_ENDPOINT || 'minio',
    port: Number(process.env.MINIO_PORT || 9000),
    useSSL: String(process.env.MINIO_USE_SSL || 'false') === 'true',
    accessKey: process.env.MINIO_ACCESS_KEY || 'lambadmin',
    secretKey: process.env.MINIO_SECRET_KEY || 'lambadmin123',
  })
}
fs.mkdirSync(UPLOAD_DIR, { recursive: true })

function normalizeLegacyAdjuntos() {
  const rows = db.prepare("SELECT * FROM adjuntos_solicitud WHERE object_key IS NULL OR object_key='' OR storage_provider IS NULL").all()
  const upd = db.prepare("UPDATE adjuntos_solicitud SET storage_provider='local',object_key=?,bucket=NULL,checksum=COALESCE(checksum,''),estado_validacion=COALESCE(estado_validacion,'pendiente') WHERE id=?")
  rows.forEach(a => {
    const key = safeName(String(a.ruta_archivo || a.nombre_archivo || `adjunto-${a.id}.pdf`).replace(/^\/?uploads\//, ''))
    const objectKey = key.includes('/') ? key : `${a.solicitud_id || 'legacy'}/${key}`
    const dest = path.join(UPLOAD_DIR, objectKey)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    if (!fs.existsSync(dest)) {
      fs.writeFileSync(dest, String(a.nombre_archivo || '').toLowerCase().endsWith('.pdf') ? buildDemoPdfBuffer(a.nombre_archivo) : Buffer.from(`LAMB University
Archivo demo: ${a.nombre_archivo || 'adjunto'}
Generado para entorno seed.
`))
    }
    upd.run(objectKey, a.id)
  })
}

normalizeLegacyAdjuntos()

async function ensureBucket() {
  if (!minioClient) return false
  const exists = await minioClient.bucketExists(MINIO_BUCKET).catch(() => false)
  if (!exists) await minioClient.makeBucket(MINIO_BUCKET)
  return true
}

function safeName(name) {
  return String(name || 'archivo.pdf').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 160)
}

function decodeBase64(data) {
  const raw = String(data || '')
  const clean = raw.includes(',') ? raw.split(',').pop() : raw
  return Buffer.from(clean, 'base64')
}

async function storeAttachmentBuffer(buffer, objectKey, contentType) {
  const checksum = crypto.createHash('sha256').update(buffer).digest('hex')
  if (minioClient) {
    try {
      await ensureBucket()
      await minioClient.putObject(MINIO_BUCKET, objectKey, buffer, buffer.length, { 'Content-Type': contentType || 'application/octet-stream' })
      return { provider: 'minio', bucket: MINIO_BUCKET, objectKey, checksum }
    } catch (e) {
      console.warn('MinIO no disponible, se usará almacenamiento local:', e.message)
    }
  }
  const dest = path.join(UPLOAD_DIR, objectKey)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(dest, buffer)
  return { provider: 'local', bucket: null, objectKey, checksum }
}

async function getStoredFileBuffer(fileRow) {
  if (!fileRow || !fileRow.object_key) return null
  if (fileRow.storage_provider === 'minio' && minioClient && fileRow.bucket) {
    try {
      const stream = await minioClient.getObject(fileRow.bucket, fileRow.object_key)
      const chunks = []
      for await (const chunk of stream) chunks.push(chunk)
      return Buffer.concat(chunks)
    } catch (e) {
      console.warn('No se pudo leer buffer desde MinIO:', e.message)
    }
  }
  const file = path.join(UPLOAD_DIR, fileRow.object_key || '')
  if (fs.existsSync(file)) return fs.readFileSync(file)
  return null
}

async function storeOptionalFirmImage(prefix, firmanteId, body, field, previous = {}) {
  const data = body?.[`${field}_data_base64`]
  if (!data) return {
    nombre: previous[`${field}_imagen_nombre`] || null,
    tipo: previous[`${field}_imagen_tipo`] || null,
    provider: previous[`${field}_imagen_storage_provider`] || null,
    bucket: previous[`${field}_imagen_bucket`] || null,
    objectKey: previous[`${field}_imagen_object_key`] || null,
    checksum: previous[`${field}_imagen_checksum`] || null,
  }
  const buffer = decodeBase64(data)
  if (!buffer.length) throw new Error(`Imagen ${field} vacía`)
  if (buffer.length > 3 * 1024 * 1024) throw new Error(`Imagen ${field} supera 3MB`)
  const nombre = safeName(body[`${field}_nombre`] || `${field}_${firmanteId}.jpg`)
  const tipo = body[`${field}_tipo`] || 'image/jpeg'
  const stored = await storeAttachmentBuffer(buffer, `firmas/${firmanteId || 'nuevo'}/${Date.now()}-${prefix}-${nombre}`, tipo)
  return { nombre, tipo, provider: stored.provider, bucket: stored.bucket, objectKey: stored.objectKey, checksum: stored.checksum }
}


async function streamStoredFile(res, fileRow, fallbackName) {
  const contentType = fileRow.tipo_archivo || 'application/octet-stream'
  const filename = safeName(fileRow.nombre_archivo || fallbackName || 'archivo')
  res.setHeader('Content-Type', contentType)
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`)
  if (fileRow.storage_provider === 'minio' && minioClient && fileRow.bucket && fileRow.object_key) {
    try {
      const stream = await minioClient.getObject(fileRow.bucket, fileRow.object_key)
      return stream.pipe(res)
    } catch (e) {
      console.warn('Fallo lectura MinIO:', e.message)
    }
  }
  const file = path.join(UPLOAD_DIR, fileRow.object_key || '')
  if (fileRow.object_key && fs.existsSync(file)) return fs.createReadStream(file).pipe(res)
  return err(res, 'Archivo físico no disponible', 404)
}

function createDownloadToken(entidadTipo, entidadId, usuarioId, minutes = 20) {
  const token = crypto.randomBytes(24).toString('hex')
  const expires = new Date(Date.now() + minutes * 60000).toISOString()
  db.prepare('INSERT INTO download_tokens (token,entidad_tipo,entidad_id,usuario_id,expires_at,created_at) VALUES (?,?,?,?,?,?)')
    .run(token, entidadTipo, entidadId, usuarioId || null, expires, now())
  return { token, expires_at: expires, url: `/api/public/download/${token}` }
}

function escapeHtml(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
}

function plainText(v) {
  return String(v ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, '')
}

function pdfEscape(v) {
  return plainText(v).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

function variableMapForSolicitud(s, codigo) {
  const fullName = `${s.nombre || ''} ${s.apellidos || ''}`.trim()
  let extra = {}
  try { extra = s.datos_json ? JSON.parse(s.datos_json) : {} } catch (_) { extra = {} }
  const cursos = Array.isArray(extra.cursos_retiro) ? extra.cursos_retiro : []
  const cursosDetalle = cursos.map(c => `${c.codigo || ''} ${c.nombre || c.curso_nombre || ''}`.trim()).filter(Boolean).join(', ')
  const fecha = new Date().toLocaleDateString('es-PE')
  const watermark = getConfigValue('demo_watermark', 'DEMO / SIN VALIDEZ LEGAL - No sustituye firma ni documento oficial')
  return {
    codigo_solicitud: s.codigo_solicitud || '',
    documento: s.documento || '',
    documento_codigo: s.documento_codigo || '',
    nombre_completo: fullName,
    nombres: s.nombre || '',
    apellidos: s.apellidos || '',
    dni: s.dni || '',
    email: s.email || '',
    telefono: s.telefono || '',
    codigo_estudiante: s.codigo_estudiante || '',
    programa: s.programa || '',
    facultad: s.facultad || '',
    semestre: s.semestre || '',
    ciclo: s.ciclo || '',
    plan: s.plan || '',
    campus: s.campus || '',
    fecha,
    fecha_larga: new Date().toLocaleString('es-PE'),
    codigo_verificacion: codigo || '',
    watermark,
    sistema: 'Sistema de tramites Lamb',
    motivo_retiro: extra.motivo || extra.motivo_retiro || '',
    tipo_retiro: extra.tipo_retiro || s.tipo_tramite_academico || '',
    cursos_retiro: String(cursos.length || ''),
    cursos_retiro_detalle: cursosDetalle,
    estado_sincronizacion: s.sync_estado || '',
  }
}

function renderVariables(template, vars, html = false) {
  let out = String(template || '')
  Object.entries(vars || {}).forEach(([key, value]) => {
    const raw = String(value ?? '')
    const val = html ? escapeHtml(raw) : raw
    out = out.split(`{{${key}}}`).join(val)
  })
  // deja visibles las variables no reconocidas para demostrar trazabilidad del motor
  return out
}

function plantillaTipoFromDocumento(nombre) {
  const x = String(nombre || '').toLowerCase()
  if (x.includes('bachiller') || x.includes('licenciatura') || x.includes('diploma') || x.includes('grado')) return 'Diploma'
  if (x.includes('record') || x.includes('récord') || x.includes('historial')) return 'Record'
  if (x.includes('constancia')) return 'Constancia'
  if (x.includes('certificado') || x.includes('notas')) return 'Certificado'
  return ''
}

function pickPlantillaForSolicitud(s, plantillaId) {
  if (plantillaId) return db.prepare('SELECT * FROM plantillas WHERE id=? AND activo=1').get(plantillaId)
  const tipo = plantillaTipoFromDocumento(s.documento)
  if (tipo) {
    const byTipo = db.prepare('SELECT * FROM plantillas WHERE activo=1 AND lower(tipo_documento)=lower(?) ORDER BY id LIMIT 1').get(tipo)
    if (byTipo) return byTipo
  }
  const firstWord = String(s.documento || '').split(/\s+/)[0]
  const byName = db.prepare('SELECT * FROM plantillas WHERE activo=1 AND (nombre LIKE ? OR tipo_documento LIKE ?) ORDER BY id LIMIT 1').get(`%${firstWord}%`, `%${firstWord}%`)
  if (byName) return byName
  if (getConfigValue('demo_documents_enabled', '1') === '1') return db.prepare('SELECT * FROM plantillas WHERE activo=1 ORDER BY id LIMIT 1').get()
  return null
}

function expectedDemoFirmantes(etapas) {
  const configs = db.prepare('SELECT * FROM firmas_config WHERE activo=1 ORDER BY orden,id').all()
  if (!configs.length) return []
  const neededTypes = new Set((etapas || []).filter(e => e.requiere_firma || ['vb','firma','consejo'].includes(e.tipo)).map(e => e.tipo === 'vb' ? 'vb' : e.tipo === 'consejo' ? 'consejo' : 'firma'))
  if (!neededTypes.size) return configs
  const filtered = configs.filter(f => neededTypes.has(f.tipo) || String(f.unidad || '').toLowerCase().includes('secretaría'))
  return filtered.length ? filtered : configs
}

function firmaLineFromConfig(f, solicitudId, vars, demo = true) {
  const firmaCodigo = demo ? `DEMO-${solicitudId}-${f.id}` : (f.codigo_verificacion || '')
  const firmaVars = {
    ...vars,
    firma_nombre: f.firmante_nombre || f.nombre || 'Firmante demostrativo',
    firma_cargo: f.cargo || '',
    firma_unidad: f.unidad || '',
    firma_tipo: String(f.tipo || 'firma').toUpperCase(),
    firma_modo: f.modo || 'manual',
    firma_sello: f.sello_texto || '',
    firma_codigo: firmaCodigo,
    fecha_firma: new Date().toLocaleString('es-PE'),
    demo_estado: demo ? 'DEMO / NO ES FIRMA REAL' : 'FIRMA REGISTRADA',
  }
  const tpl = f.plantilla_demo || `[{{firma_tipo}}] {{firma_nombre}}\n{{firma_cargo}} - {{firma_unidad}}\n{{firma_sello}}\nCódigo: {{firma_codigo}}`
  const rendered = renderVariables(tpl, firmaVars, false).split(/\n+/).filter(Boolean)
  return { demo, codigo: firmaCodigo, firmante: f, rendered }
}

function buildFirmaRows(solicitudId, etapas, vars) {
  const applied = db.prepare(`SELECT fs.*,fc.nombre AS firmante_nombre,fc.cargo,fc.unidad,fc.tipo AS config_tipo,fc.modo AS config_modo,fc.sello_texto,fc.plantilla_demo,
      fc.firma_imagen_nombre,fc.firma_imagen_tipo,fc.firma_imagen_storage_provider,fc.firma_imagen_bucket,fc.firma_imagen_object_key,fc.firma_imagen_checksum,
      fc.sello_imagen_nombre,fc.sello_imagen_tipo,fc.sello_imagen_storage_provider,fc.sello_imagen_bucket,fc.sello_imagen_object_key,fc.sello_imagen_checksum
    FROM firmas_solicitud fs LEFT JOIN firmas_config fc ON fs.firmante_id=fc.id WHERE fs.solicitud_id=? ORDER BY fs.created_at`).all(solicitudId)
  const rows = applied.map(f => firmaLineFromConfig({ ...f, nombre: f.firmante_nombre || 'Firmante registrado', tipo: f.tipo || f.config_tipo, modo: f.modo || f.config_modo }, solicitudId, vars, false))
  if (getConfigValue('demo_signatures_enabled', '1') === '1') {
    const appliedIds = new Set(applied.map(x => Number(x.firmante_id)).filter(Boolean))
    expectedDemoFirmantes(etapas).forEach(f => {
      if (!appliedIds.has(Number(f.id)) && Number(f.demo_firma ?? 1) === 1) rows.push(firmaLineFromConfig(f, solicitudId, vars, true))
    })
  }
  return rows
}

function availableTemplateVariables() {
  return [
    'codigo_solicitud','documento','documento_codigo','nombre_completo','nombres','apellidos','dni','email','telefono','codigo_estudiante','programa','facultad','semestre','ciclo','plan','campus','fecha','fecha_larga','codigo_verificacion','watermark','sistema',
    'motivo_retiro','tipo_retiro','cursos_retiro','cursos_retiro_detalle','estado_sincronizacion','firma_nombre','firma_cargo','firma_unidad','firma_tipo','firma_modo','firma_sello','firma_codigo','fecha_firma','demo_estado'
  ]
}

function buildSimplePdf(title, lines) {
  const safeTitle = plainText(title || 'Documento LAMB')
  const maxLines = 44
  const pages = []
  const allLines = [safeTitle, '', ...lines.map(plainText)]
  for (let i = 0; i < allLines.length; i += maxLines) pages.push(allLines.slice(i, i + maxLines))
  const objects = []
  const add = body => { objects.push(body); return objects.length }
  const catalogId = add('')
  const pagesId = add('')
  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  const fontBoldId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>')
  const pageIds = []
  const contentIds = []
  pages.forEach((pageLines, idx) => {
    const ops = ['BT', '/F2 16 Tf', '50 790 Td', `(${pdfEscape(safeTitle)}) Tj`, '/F1 10 Tf', '0 -28 Td']
    pageLines.slice(2).forEach(line => {
      const chunks = String(line || ' ').match(/.{1,96}/g) || [' ']
      chunks.forEach(ch => { ops.push(`(${pdfEscape(ch)}) Tj`); ops.push('0 -15 Td') })
    })
    ops.push('/F1 8 Tf', '0 -10 Td', `(Pagina ${idx+1} de ${pages.length} - Sistema de tramites Lamb) Tj`, 'ET')
    const stream = ops.join('\n')
    const contentId = add(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`)
    const pageId = add('')
    contentIds.push(contentId); pageIds.push(pageId)
  })
  objects[catalogId-1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`
  objects[pagesId-1] = `<< /Type /Pages /Kids [${pageIds.map(id=>`${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`
  pageIds.forEach((pageId, idx) => {
    objects[pageId-1] = `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentIds[idx]} 0 R >>`
  })
  let out = '%PDF-1.4\n% LAMB\n'
  const offsets = [0]
  objects.forEach((obj, idx) => {
    offsets.push(Buffer.byteLength(out))
    out += `${idx+1} 0 obj\n${obj}\nendobj\n`
  })
  const xref = Buffer.byteLength(out)
  out += `xref\n0 ${objects.length+1}\n0000000000 65535 f \n`
  for (let i=1;i<offsets.length;i++) out += `${String(offsets[i]).padStart(10,'0')} 00000 n \n`
  out += `trailer\n<< /Size ${objects.length+1} /Root ${catalogId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'binary')
}

function buildDemoPdfBuffer(nombre, extraLines = []) {
  return buildSimplePdf(nombre || 'Archivo demo LAMB', [
    'Sistema de tramites Lamb',
    'Archivo seed generado automaticamente para evitar enlaces rotos.',
    `Nombre: ${nombre || 'archivo demo'}`,
    `Fecha: ${new Date().toISOString()}`,
    ...extraLines,
  ])
}


function jpegDimensions(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null
  let i = 2
  while (i < buffer.length - 9) {
    if (buffer[i] !== 0xff) { i++; continue }
    const marker = buffer[i+1]
    const len = buffer.readUInt16BE(i+2)
    if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) {
      return { height: buffer.readUInt16BE(i+5), width: buffer.readUInt16BE(i+7) }
    }
    i += 2 + len
  }
  return null
}

function buildVisualPdf(title, lines, images = []) {
  const safeTitle = plainText(title || 'Documento LAMB')
  const cleanLines = lines.flatMap(line => (String(line || ' ').match(/.{1,92}/g) || [' '])).slice(0, 54)
  const objects = []
  const add = body => { objects.push(Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'binary')); return objects.length }
  const catalogId = add('')
  const pagesId = add('')
  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  const fontBoldId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>')
  const imageRefs = []
  images.slice(0, 6).forEach((img, idx) => {
    const dims = jpegDimensions(img.buffer)
    if (!dims) return
    const header = Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${dims.width} /Height ${dims.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.buffer.length} >>\nstream\n`, 'binary')
    const footer = Buffer.from('\nendstream', 'binary')
    const id = add(Buffer.concat([header, img.buffer, footer]))
    imageRefs.push({ id, name: `Im${idx+1}`, label: plainText(img.label || 'Firma visual') })
  })
  const ops = ['BT','/F2 16 Tf','45 800 Td',`(${pdfEscape(safeTitle)}) Tj`,'/F1 9 Tf','0 -22 Td']
  cleanLines.forEach(line => { ops.push(`(${pdfEscape(line)}) Tj`); ops.push('0 -13 Td') })
  ops.push('ET')
  imageRefs.forEach((im, idx) => {
    const col = idx % 2
    const row = Math.floor(idx / 2)
    const x = col === 0 ? 55 : 325
    const y = 120 - row * 72
    const w = 170
    const h = 50
    ops.push('BT','/F1 8 Tf',`${x} ${y+h+6} Td`, `(${pdfEscape(im.label)}) Tj`, 'ET')
    ops.push('q', `${w} 0 0 ${h} ${x} ${y} cm`, `/${im.name} Do`, 'Q')
  })
  ops.push('BT','/F1 7 Tf','45 28 Td',`(${pdfEscape('DEMO / SIN VALIDEZ LEGAL - Sistema de tramites Lamb')}) Tj`,'ET')
  const stream = ops.join('\n')
  const contentId = add(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`)
  const pageId = add('')
  objects[catalogId-1] = Buffer.from(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`, 'binary')
  objects[pagesId-1] = Buffer.from(`<< /Type /Pages /Kids [${pageId} 0 R] /Count 1 >>`, 'binary')
  const xobjects = imageRefs.length ? `/XObject << ${imageRefs.map(x => `/${x.name} ${x.id} 0 R`).join(' ')} >>` : ''
  objects[pageId-1] = Buffer.from(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontId} 0 R /F2 ${fontBoldId} 0 R >> ${xobjects} >> /Contents ${contentId} 0 R >>`, 'binary')
  const chunks = [Buffer.from('%PDF-1.4\n% LAMB visual\n', 'binary')]
  const totalLen = () => chunks.reduce((a,b)=>a+b.length,0)
  const offsets = [0]
  objects.forEach((obj, idx) => {
    offsets.push(totalLen())
    chunks.push(Buffer.from(`${idx+1} 0 obj\n`, 'binary'), obj, Buffer.from('\nendobj\n', 'binary'))
  })
  const xref = totalLen()
  chunks.push(Buffer.from(`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`, 'binary'))
  for (let i=1;i<offsets.length;i++) chunks.push(Buffer.from(`${String(offsets[i]).padStart(10,'0')} 00000 n \n`, 'binary'))
  chunks.push(Buffer.from(`trailer\n<< /Size ${objects.length+1} /Root ${catalogId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'binary'))
  return Buffer.concat(chunks)
}

async function firmaVisualImages(firmaRows) {
  const out = []
  for (const row of firmaRows) {
    const f = row.firmante || {}
    for (const kind of ['firma','sello']) {
      const object_key = f[`${kind}_imagen_object_key`]
      const tipo = f[`${kind}_imagen_tipo`] || ''
      if (!object_key || !String(tipo).includes('jpeg')) continue
      const buffer = await getStoredFileBuffer({ storage_provider:f[`${kind}_imagen_storage_provider`], bucket:f[`${kind}_imagen_bucket`], object_key, tipo_archivo:tipo })
      if (buffer && jpegDimensions(buffer)) out.push({ buffer, label: `${kind === 'firma' ? 'Firma' : 'Sello'} ${row.demo ? 'demo' : 'registrado'}: ${f.firmante_nombre || f.nombre || ''}` })
    }
  }
  return out
}


const BASE_PDF_DIR = path.join(__dirname, 'seed', 'base_pdfs')

function basePdfFilenameForPlantilla(p) {
  const x = `${p?.nombre || ''} ${p?.tipo_documento || ''}`.toLowerCase()
  if (x.includes('constancia')) return 'plantilla_constancia_base.pdf'
  if (x.includes('diploma') || x.includes('bachiller') || x.includes('licenciatura') || x.includes('grado')) return 'plantilla_diploma_base.pdf'
  if (x.includes('record') || x.includes('récord') || x.includes('historial')) return 'plantilla_record_base.pdf'
  if (x.includes('certificado') || x.includes('notas')) return 'plantilla_certificado_base.pdf'
  return 'plantilla_general_base.pdf'
}

function basePdfBufferForPlantilla(p) {
  const filename = basePdfFilenameForPlantilla(p)
  const file = path.join(BASE_PDF_DIR, filename)
  if (fs.existsSync(file)) return { filename, buffer: fs.readFileSync(file) }
  const content = String(p?.contenido || '').trim()
  const lines = content ? content.split(/\n+/) : [
    'Sistema de tramites Lamb',
    'Plantilla PDF base demostrativa.',
    'Variables: {{nombre_completo}}, {{dni}}, {{codigo_estudiante}}, {{programa}}, {{facultad}}, {{codigo_solicitud}}, {{codigo_verificacion}}',
    getConfigValue('demo_watermark', 'DEMO / SIN VALIDEZ LEGAL - No sustituye firma ni documento oficial'),
  ]
  return { filename: safeName(p?.archivo || `${p?.nombre || 'plantilla'}_base.pdf`), buffer: buildSimplePdf(p?.nombre || 'Plantilla base LAMB', lines) }
}

async function ensurePlantillaPdf(plantillaId, options = {}) {
  const p0 = db.prepare('SELECT * FROM plantillas WHERE id=?').get(plantillaId)
  if (!p0) return null

  const hasStoredFile = !!(p0.object_key && p0.tipo_archivo && String(p0.tipo_archivo).includes('pdf'))
  const isBaseGenerated = String(p0.object_key || '').startsWith('plantillas/base/')
  const shouldMoveToMinio = !!(minioClient && hasStoredFile && p0.storage_provider !== 'minio' && isBaseGenerated)
  if (hasStoredFile && !options.force && !shouldMoveToMinio) return p0

  const { filename, buffer } = basePdfBufferForPlantilla(p0)
  const archivo = safeName(p0.archivo || filename || `${p0.nombre || 'plantilla'}.pdf`).replace(/\.txt$/i, '.pdf')
  const objectKey = `plantillas/base/${p0.id}-${archivo}`
  const stored = await storeAttachmentBuffer(buffer, objectKey, 'application/pdf')
  db.prepare(`UPDATE plantillas
    SET archivo=?,formato='PDF',tamano_kb=?,tipo_archivo='application/pdf',storage_provider=?,bucket=?,object_key=?,checksum=?,updated_at=?
    WHERE id=?`)
    .run(archivo, Math.max(1, Math.round(buffer.length / 1024)), stored.provider, stored.bucket, stored.objectKey, stored.checksum, now(), p0.id)
  audit(db, null, 'plantillas', p0.id, 'pdf_base', `Plantilla base PDF cargada en ${stored.provider}: ${archivo}`)
  return db.prepare('SELECT * FROM plantillas WHERE id=?').get(plantillaId)
}

async function bootstrapBaseTemplatePdfs(label = 'boot') {
  const rows = db.prepare('SELECT id,nombre,archivo,tipo_documento,tipo_archivo,storage_provider,object_key,contenido FROM plantillas WHERE activo=1 ORDER BY id').all()
  let fixed = 0
  for (const row of rows) {
    const hasPdf = !!(row.object_key && String(row.tipo_archivo || '').includes('pdf'))
    const baseLocal = String(row.object_key || '').startsWith('plantillas/base/') && row.storage_provider !== 'minio' && minioClient
    if (!hasPdf || baseLocal) {
      await ensurePlantillaPdf(row.id, { force: !hasPdf || baseLocal })
      fixed++
    }
  }
  if (fixed) console.log(`Plantillas base PDF sincronizadas (${label}): ${fixed}`)
}

function generateDocumentoHtml(solicitudId, plantillaId) {
  const s = db.prepare(`SELECT s.*,d.nombre AS documento,d.codigo AS documento_codigo,d.costo,u.nombre,u.apellidos,u.email,u.dni,u.telefono,e.codigo_estudiante,e.ciclo,e.plan,e.semestre,p.nombre AS programa,f.nombre AS facultad
    FROM solicitudes s JOIN documentos_servicio d ON s.documento_servicio_id=d.id JOIN estudiantes e ON s.estudiante_id=e.id JOIN usuarios u ON e.usuario_id=u.id JOIN programas p ON e.programa_id=p.id JOIN facultades f ON p.facultad_id=f.id WHERE s.id=?`).get(solicitudId)
  if (!s) throw new Error('Solicitud no encontrada')
  const plantilla = pickPlantillaForSolicitud(s, plantillaId)
  const etapas = db.prepare('SELECT * FROM solicitud_etapas WHERE solicitud_id=? ORDER BY orden,id').all(solicitudId)
  const codigo = `DOC-${s.codigo_solicitud}-${Date.now().toString(36).toUpperCase()}`
  const vars = variableMapForSolicitud(s, codigo)
  const cuerpo = plantilla?.contenido || `DOCUMENTO DEMOSTRATIVO\n\n{{sistema}} certifica el trámite {{documento}} para {{nombre_completo}}.\n\n{{watermark}}`
  const body = renderVariables(cuerpo, vars, true).replace(/\n/g, '<br>')
  const firmaRows = buildFirmaRows(solicitudId, etapas, vars)
  const firmaCards = firmaRows.length ? firmaRows.map(row => `<div class="sig ${row.demo ? 'demo' : ''}">${row.rendered.map(x => `<div>${escapeHtml(x)}</div>`).join('')}<small>${row.demo ? 'Plantilla demostrativa. No representa firma real.' : 'Firma/VB registrado en el sistema.'}</small></div>`).join('') : `<div class="sig demo"><b>Sin firmantes configurados</b><br><small>Configure firmantes o plantillas demo en Admin > Configuración.</small></div>`
  const etapaRows = etapas.map(e => `<tr><td>${e.orden}</td><td>${escapeHtml(e.nombre)}</td><td>${escapeHtml(e.responsable || '')}</td><td>${escapeHtml(e.estado)}</td><td>${escapeHtml(e.acta_numero || '')}</td></tr>`).join('')
  return { codigo, plantilla, nombre: `${s.codigo_solicitud}_${safeName(s.documento)}.html`, html: `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(s.documento)}</title><style>body{font-family:Arial,sans-serif;color:#172033;margin:40px}.brand{color:#003b71;font-weight:800}.watermark{border:2px dashed #b45309;background:#fff7ed;color:#92400e;padding:10px;border-radius:12px;font-weight:800;text-align:center}.box{border:1px solid #d8e0ea;border-radius:14px;padding:18px;margin:18px 0}.sig{display:inline-block;border-top:1px solid #172033;margin:30px 22px 0 0;padding-top:8px;min-width:220px;text-align:center}.sig.demo{border-color:#b45309;background:#fff7ed;padding:10px;border-radius:10px}table{width:100%;border-collapse:collapse}td,th{border:1px solid #e5e7eb;padding:8px;font-size:12px}.code{font-family:monospace;background:#eef6ff;padding:7px 10px;border-radius:8px}</style></head><body><h1 class="brand">Sistema de tramites Lamb</h1><div class="watermark">${escapeHtml(vars.watermark)}</div><p class="code">Código de verificación: ${codigo}</p><div class="box"><h2>${escapeHtml(s.documento)}</h2><p>${body}</p></div><div class="box"><h3>Datos del estudiante</h3><p><b>${escapeHtml(s.nombre)} ${escapeHtml(s.apellidos)}</b><br>DNI: ${escapeHtml(s.dni)} · Código: ${escapeHtml(s.codigo_estudiante)}<br>${escapeHtml(s.programa)} · ${escapeHtml(s.facultad)}</p></div><div class="box"><h3>Flujo de aprobación</h3><table><thead><tr><th>#</th><th>Etapa</th><th>Responsable</th><th>Estado</th><th>Acta</th></tr></thead><tbody>${etapaRows}</tbody></table></div><h3>Firmas / VB / plantillas demo</h3>${firmaCards}<p style="margin-top:40px;font-size:11px;color:#64748b">Documento emitido automáticamente por Lamb Trámites. Plantilla: ${escapeHtml(plantilla?.nombre || 'fallback demo')}. Fecha: ${new Date().toLocaleString('es-PE')}</p></body></html>` }
}

async function generateDocumentoPdf(solicitudId, plantillaId) {
  const s = db.prepare(`SELECT s.*,d.nombre AS documento,d.codigo AS documento_codigo,d.costo,u.nombre,u.apellidos,u.email,u.dni,u.telefono,e.codigo_estudiante,e.ciclo,e.plan,e.semestre,p.nombre AS programa,f.nombre AS facultad
    FROM solicitudes s JOIN documentos_servicio d ON s.documento_servicio_id=d.id JOIN estudiantes e ON s.estudiante_id=e.id JOIN usuarios u ON e.usuario_id=u.id JOIN programas p ON e.programa_id=p.id JOIN facultades f ON p.facultad_id=f.id WHERE s.id=?`).get(solicitudId)
  if (!s) throw new Error('Solicitud no encontrada')
  const plantilla = pickPlantillaForSolicitud(s, plantillaId)
  const etapas = db.prepare('SELECT * FROM solicitud_etapas WHERE solicitud_id=? ORDER BY orden,id').all(solicitudId)
  const codigo = `DOC-${s.codigo_solicitud}-${Date.now().toString(36).toUpperCase()}`
  const vars = variableMapForSolicitud(s, codigo)
  const cuerpo = plantilla?.contenido || `DOCUMENTO DEMOSTRATIVO\n\n{{sistema}} certifica el trámite {{documento}} para {{nombre_completo}}.\n\n{{watermark}}`
  const body = renderVariables(cuerpo, vars, false)
  const firmaRows = buildFirmaRows(solicitudId, etapas, vars)
  const lines = [
    vars.watermark,
    '',
    `Codigo de verificacion: ${codigo}`,
    `Plantilla usada: ${plantilla?.nombre || 'fallback demo sin plantilla especifica'}`,
    `Solicitud: ${s.codigo_solicitud}`,
    `Documento: ${s.documento}`,
    `Estudiante: ${s.nombre} ${s.apellidos}`,
    `DNI: ${s.dni || ''}`,
    `Codigo estudiante: ${s.codigo_estudiante || ''}`,
    `Programa: ${s.programa || ''}`,
    `Facultad: ${s.facultad || ''}`,
    '',
    'Contenido renderizado con variables:',
    ...String(body).split(/\n+/).flatMap(x => x.match(/.{1,100}/g) || ['']),
    '',
    'Flujo de aprobacion:',
    ...etapas.map(e => `${e.orden}. ${e.nombre} - ${e.responsable || ''} - ${e.estado}${e.acta_numero ? ' - Acta: '+e.acta_numero : ''}${e.acuerdo ? ' - Acuerdo: '+e.acuerdo : ''}`),
    '',
    'Firmas / VB / sellos:',
    ...(firmaRows.length ? firmaRows.flatMap(row => [row.demo ? '--- PLANTILLA DEMO DE FIRMA / NO ES FIRMA REAL ---' : '--- FIRMA/VB REGISTRADO ---', ...row.rendered]) : ['No hay firmantes configurados.']),
    '',
    'Las imágenes de firma y sello cargadas se insertan visualmente al pie cuando existen. Todo elemento demo queda marcado como SIN VALIDEZ LEGAL.',
    '',
    `Emitido automaticamente: ${new Date().toLocaleString('es-PE')}`,
  ]
  const images = await firmaVisualImages(firmaRows)
  const buffer = images.length ? buildVisualPdf(`Sistema de tramites Lamb - ${s.documento}`, lines, images) : buildSimplePdf(`Sistema de tramites Lamb - ${s.documento}`, lines)
  return { codigo, plantilla, nombre: `${s.codigo_solicitud}_${safeName(s.documento)}.pdf`, buffer }
}

function currentIp(req) {
  return (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim()
}

function staffOnly(req, res) {
  if (!isStaff(req.session.user)) { err(res, 'No autorizado', 403); return false }
  return true
}

const ROLE_CAPABILITIES = {
  admin: ['*'],
  secretaria: ['bandeja','solicitudes','adjuntos'],
  director_escuela: ['director_escuela','bandeja','solicitudes','requisitos'],
  secretaria_general: ['bandeja','solicitudes','adjuntos','vb','emision','plantillas','firmas_config','usuarios','catalogo','reportes','auditoria'],
  finanzas: ['pagos','reportes_pagos'],
  registro_academico: ['requisitos','bandeja','solicitudes','reportes'],
  consejo_facultad: ['consejo_facultad','bandeja','solicitudes'],
  consejo_universitario: ['consejo_universitario','bandeja','solicitudes'],
  rectorado: ['firma_final','bandeja','solicitudes'],
}
function hasCapability(user, cap) {
  if (!user) return false
  const caps = ROLE_CAPABILITIES[user.rol] || []
  return caps.includes('*') || caps.includes(cap)
}
function requireCapability(req, res, cap) {
  if (!hasCapability(req.session.user, cap)) { err(res, 'No autorizado para esta operación', 403); return false }
  return true
}
function canOperateEtapa(user, etapa, action = 'aprobar') {
  if (!user || user.rol === 'admin') return !!user
  const tipo = String(etapa?.tipo || '').toLowerCase()
  const resp = String(etapa?.responsable || '').toLowerCase()
  if (tipo === 'director_escuela' || resp.includes('director de escuela')) return hasCapability(user, 'director_escuela')
  if (tipo === 'procesamiento_retiro' || tipo === 'sync_academico') return hasCapability(user, 'emision') || hasCapability(user, 'vb')
  if (tipo === 'validacion' || resp.includes('registro')) return hasCapability(user, 'requisitos')
  if (tipo === 'vb' || resp.includes('secretaría general') || resp.includes('secretaria general')) return hasCapability(user, 'vb')
  if (tipo === 'emision' || resp.includes('emisión') || resp.includes('emision')) return hasCapability(user, 'emision')
  if (tipo === 'consejo' && (resp.includes('facultad') || resp.includes('decano'))) return hasCapability(user, 'consejo_facultad')
  if (tipo === 'consejo' && resp.includes('universitario')) return hasCapability(user, 'consejo_universitario')
  if (tipo === 'firma' && (resp.includes('rectorado') || resp.includes('rector'))) return hasCapability(user, 'firma_final')
  if (tipo === 'firma') return hasCapability(user, 'vb') || hasCapability(user, 'firma_final')
  return hasCapability(user, 'solicitudes') || hasCapability(user, 'bandeja')
}

function getSolicitudBasic(id) {
  return db.prepare('SELECT * FROM solicitudes WHERE id=?').get(id)
}

function createSolicitudWorkflow(solicitudId) {
  const s = getSolicitudBasic(solicitudId)
  if (!s) return
  const reqs = db.prepare('SELECT * FROM requisitos WHERE documento_servicio_id=? AND activo=1 ORDER BY orden').all(s.documento_servicio_id)
  const insReq = db.prepare('INSERT OR IGNORE INTO solicitud_requisitos (solicitud_id,requisito_id,estado,fuente,validado_at,observacion,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
  for (const r of reqs) {
    const auto = r.tipo === 'automatico'
    insReq.run(solicitudId, r.id, auto ? 'aprobado' : 'pendiente', auto ? 'sistema_academico' : 'manual', auto ? now() : null, auto ? 'Validado automáticamente sin modificar el esquema académico' : null, now(), now())
  }
  const ruta = db.prepare('SELECT * FROM rutas_aprobacion WHERE documento_servicio_id=? AND activo=1 ORDER BY COALESCE(version,1) DESC, id DESC LIMIT 1').get(s.documento_servicio_id)
  if (ruta) {
    const etapas = db.prepare('SELECT * FROM etapas_ruta WHERE ruta_aprobacion_id=? ORDER BY orden,id').all(ruta.id)
    const insEtapa = db.prepare('INSERT OR IGNORE INTO solicitud_etapas (solicitud_id,ruta_aprobacion_id,etapa_ruta_id,orden,nombre,responsable,tipo,estado,requiere_aprobacion,requiere_firma,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    etapas.forEach((e, idx) => insEtapa.run(solicitudId, ruta.id, e.id, e.orden, e.nombre, e.responsable, e.tipo || 'revision', idx === 0 ? 'en_proceso' : 'pendiente', e.requiere_aprobacion ?? 1, e.requiere_firma || 0, now(), now()))
  }
}

function recalcSolicitudProgress(solicitudId) {
  const etapas = db.prepare('SELECT * FROM solicitud_etapas WHERE solicitud_id=? ORDER BY orden,id').all(solicitudId)
  if (!etapas.length) return
  const rejected = etapas.find(e => e.estado === 'rechazada')
  const done = etapas.filter(e => ['aprobada','omitida','firmada'].includes(e.estado)).length
  const progress = Math.max(5, Math.min(100, Math.round((done / etapas.length) * 100)))
  const active = etapas.find(e => !['aprobada','omitida','firmada'].includes(e.estado)) || etapas[etapas.length - 1]
  let estado = 'en_proceso'
  if (rejected) estado = 'rechazada'
  else if (done === etapas.length) estado = 'entregada'
  else if (progress >= 70) estado = 'aprobada'
  else if (progress >= 20) estado = 'en_revision'
  db.prepare('UPDATE solicitudes SET progreso=?,etapa_actual=?,estado=?,updated_at=? WHERE id=?')
    .run(progress, active.orden || 1, estado, now(), solicitudId)
}

function validateRequiredRequirements(solicitudId) {
  const rows = db.prepare(`
    SELECT r.id,r.nombre,r.obligatorio,r.tipo,COALESCE(sr.estado,'pendiente') AS estado,
           COUNT(a.id) AS adjuntos
    FROM solicitudes s
    JOIN requisitos r ON r.documento_servicio_id=s.documento_servicio_id AND r.activo=1
    LEFT JOIN solicitud_requisitos sr ON sr.solicitud_id=s.id AND sr.requisito_id=r.id
    LEFT JOIN adjuntos_solicitud a ON a.solicitud_id=s.id AND a.requisito_id=r.id
    WHERE s.id=?
    GROUP BY r.id
    ORDER BY r.orden`).all(solicitudId)
  return rows.filter(r => Number(r.obligatorio) === 1 && !['aprobado','validado'].includes(r.estado) && !(r.tipo !== 'automatico' && r.adjuntos > 0 && r.estado === 'adjuntado'))
}

function applyFirma({ solicitudId, etapaId, firmanteId, usuarioId, tipo, modo, observacion }) {
  const firmante = db.prepare('SELECT * FROM firmas_config WHERE id=? AND activo=1').get(firmanteId)
  if (!firmante) throw new Error('Firmante no configurado o inactivo')
  const codigo = `LAMB-${solicitudId}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2,6).toUpperCase()}`
  db.prepare(`INSERT OR IGNORE INTO firmas_solicitud (solicitud_id,etapa_id,firmante_id,usuario_id,tipo,modo,codigo_verificacion,sello_texto,observacion,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(solicitudId, etapaId || null, firmanteId, usuarioId, tipo || firmante.tipo, modo || firmante.modo, codigo, firmante.sello_texto, observacion || null, now())
  if (etapaId) db.prepare('UPDATE solicitud_etapas SET estado=?,firmado_por=?,aprobado_por=?,aprobado_at=?,updated_at=? WHERE id=?').run('firmada', usuarioId, usuarioId, now(), now(), etapaId)
  return { codigo_verificacion: codigo, firmante }
}


function isRetiroSolicitud(s) {
  const code = String(s?.documento_codigo || s?.codigo || '').toUpperCase()
  const tipo = String(s?.tipo_tramite_academico || '').toLowerCase()
  const doc = String(s?.documento || '').toLowerCase()
  return code.startsWith('RET-') || tipo.startsWith('retiro') || doc.includes('retiro')
}
function retiroNuevoEstado(tipo) {
  // El sistema académico LAMB espera ACAD_CURSO_ALUMNO.ESTADO = 3 para cursos retirados.
  // La diferencia entre definitivo, temporal y asignatura se conserva en solicitudes.tipo_tramite_academico/datos_json y estado del estudiante.
  return '3'
}
function queueOracleSync(db, solicitudId, entidad, accion, payload, sqlPreview) {
  db.prepare('INSERT INTO oracle_sync_jobs (solicitud_id,entidad,accion,estado,payload_json,sql_preview,created_at) VALUES (?,?,?,?,?,?,?)')
    .run(solicitudId, entidad, accion, 'pendiente', JSON.stringify(payload || {}), sqlPreview || '', now())
}
async function processRetiroAcademico(solicitudId, userId) {
  const s = db.prepare(`SELECT s.*,d.codigo AS documento_codigo,d.nombre AS documento,e.id AS estudiante_id,e.codigo_estudiante,e.estado AS estudiante_estado,u.nombre,u.apellidos
    FROM solicitudes s JOIN documentos_servicio d ON s.documento_servicio_id=d.id JOIN estudiantes e ON s.estudiante_id=e.id JOIN usuarios u ON e.usuario_id=u.id WHERE s.id=?`).get(solicitudId)
  if (!s || !isRetiroSolicitud(s)) return { processed:false, message:'No es trámite de retiro' }
  let datos = {}
  try { datos = s.datos_json ? JSON.parse(s.datos_json) : {} } catch (_) { datos = {} }
  const tipo = datos.tipo_retiro || s.tipo_tramite_academico || (String(s.documento_codigo).includes('DEF') ? 'retiro_definitivo' : String(s.documento_codigo).includes('TEMP') ? 'retiro_temporal' : 'retiro_asignatura')
  const nuevo = retiroNuevoEstado(tipo)
  const selected = db.prepare('SELECT * FROM solicitud_cursos_retiro WHERE solicitud_id=?').all(solicitudId)
  const courseRows = selected.length ? selected : db.prepare(`SELECT ca.id_curso_alumno,ca.id_carga_curso,ca.id_curso_detalle,ca.id_plan_curso,ac.nombre AS curso_nombre,ac.codigo AS curso_codigo,acd.credito AS creditos,ca.estado AS estado_anterior
      FROM acad_curso_alumno ca LEFT JOIN acad_curso_detalle acd ON acd.id_curso_detalle=ca.id_curso_detalle LEFT JOIN acad_curso ac ON ac.id_curso=acd.id_curso WHERE ca.estudiante_id=? AND ca.estado='1'`).all(s.estudiante_id)
  if (!courseRows.length) return { processed:false, message:'No hay cursos activos para procesar' }
  const updCA = db.prepare('UPDATE acad_curso_alumno SET estado=?,fecha_fin_curso=?,observacion=?,solicitud_retiro_id=?,updated_at=? WHERE id_curso_alumno=?')
  const updSel = db.prepare('UPDATE solicitud_cursos_retiro SET estado_nuevo=?,procesado=1,updated_at=? WHERE solicitud_id=? AND id_curso_alumno=?')
  courseRows.forEach(c => {
    updCA.run(nuevo, now().slice(0,10), `Retiro procesado por solicitud ${s.codigo_solicitud}`, solicitudId, now(), c.id_curso_alumno)
    updSel.run(nuevo, now(), solicitudId, c.id_curso_alumno)
  })
  if (nuevo === 'RD') db.prepare("UPDATE estudiantes SET estado='retirado_definitivo' WHERE id=?").run(s.estudiante_id)
  if (nuevo === 'RT') db.prepare("UPDATE estudiantes SET estado='retirado_temporal' WHERE id=?").run(s.estudiante_id)
  const idCursoAlumno = courseRows.map(c => Number(c.id_curso_alumno)).filter(Boolean)
  const externalBody = { codigo: s.codigo_estudiante, id_curso_alumno: idCursoAlumno }
  const payload = { solicitud_id: solicitudId, codigo_solicitud: s.codigo_solicitud, tipo_retiro: tipo, nuevo_estado: nuevo, codigo: s.codigo_estudiante, id_curso_alumno: idCursoAlumno, external_body: externalBody, cursos: courseRows.map(c => ({ id_curso_alumno:c.id_curso_alumno, id_carga_curso:c.id_carga_curso, id_curso_detalle:c.id_curso_detalle, estado:nuevo })) }
  const sql = courseRows.map(c => `UPDATE DAVID.ACAD_CURSO_ALUMNO SET ESTADO='3', FECHA_FIN_CURSO=SYSDATE, OBSERVACION='retirado por lamb tramites' WHERE ID_CURSO_ALUMNO=${c.id_curso_alumno} AND ID_PERSONA=(SELECT ID_PERSONA FROM MOISES.PERSONA WHERE CODIGO='${s.codigo_estudiante}');`).join('\n')
  payload.sql_preview = sql
  const pgMirror = await postgresMirror.applyWithdrawal(payload).catch(e => ({ enabled:true, updated:0, error:e.message }))
  queueOracleSync(db, solicitudId, 'DAVID.ACAD_CURSO_ALUMNO', 'UPDATE_RETIRO', { ...payload, postgres_mirror: pgMirror }, sql)
  const jobId = db.prepare('SELECT last_insert_rowid() AS id').get().id
  db.prepare("UPDATE solicitudes SET sync_estado='local_actualizado', updated_at=? WHERE id=?").run(now(), solicitudId)
  let dispatch = null
  if (configBool('academic_sync_push_on_withdrawal', '1')) {
    dispatch = await dispatchAcademicWithdrawalJob(jobId)
  } else {
    db.prepare('UPDATE oracle_sync_jobs SET estado=?,resultado=? WHERE id=?').run('pendiente_servicio', 'Push automático deshabilitado por configuración', jobId)
    db.prepare("UPDATE solicitudes SET sync_estado='pendiente_servicio', updated_at=? WHERE id=?").run(now(), solicitudId)
    dispatch = { queued:true, message:'Push automático deshabilitado' }
  }
  const finalSync = dispatch?.ok ? 'sincronizado_externo' : 'pendiente_servicio'
  db.prepare('INSERT INTO historial_solicitud (solicitud_id,usuario_id,etapa,responsable,estado_anterior,estado_nuevo,observacion,fecha_accion,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(solicitudId, userId || null, 'Sincronización académica', 'Sistema académico', s.sync_estado || 'pendiente', finalSync, `Cursos actualizados en espejo académico: ${courseRows.length}. Estado Oracle propuesto: ${nuevo}. Servicio: ${dispatch?.message || (dispatch?.ok ? 'sincronizado' : dispatch?.error || 'pendiente')}`, now(), now())
  return { processed:true, total: courseRows.length, nuevo_estado: nuevo, job_id: jobId, dispatch }
}

// Health
app.get('/api/health', (_, res) => ok(res, {
  status: 'ok',
  service: 'Lamb Trámites API',
  version: '1.1.0',
  port: Number(process.env.PORT || 8000),
  storage: STORAGE_PROVIDER === 'minio' ? 'minio-s3-compatible' : 'sqlite-local-persistent-volume',
  database_engine: process.env.DATABASE_ENGINE || 'sqlite',
  postgres_academic_enabled: String(process.env.POSTGRES_ACADEMIC_ENABLED || '0') === '1',
  postgres_app_mirror: String(process.env.DATABASE_ENGINE || '').toLowerCase() === 'postgres',
}))


// SYSTEM STATUS / SECRET CONTROL
app.get('/api/system/status', (_, res) => ok(res, systemStatusPayload()))

app.get('/api/secret/system/status', (req, res) => {
  if (!validSecret(req)) return err(res, 'Clave secreta inválida', 403)
  ok(res, systemStatusPayload())
})

app.post('/api/secret/system/toggle', (req, res) => {
  if (!validSecret(req)) return err(res, 'Clave secreta inválida', 403)
  const enabled = req.body.enabled === true || req.body.enabled === 1 || req.body.enabled === '1'
  setConfigValue('system_enabled', enabled ? '1' : '0', 'Disponibilidad general del sistema: 1 habilitado, 0 inhabilitado')
  if (typeof req.body.message === 'string' && req.body.message.trim()) {
    setConfigValue('system_disabled_message', req.body.message.trim(), 'Mensaje visible cuando el sistema se inhabilita desde la ruta secreta')
  }
  audit(db, null, 'sistema_config', null, enabled ? 'habilitar_sistema' : 'inhabilitar_sistema', `Ruta secreta desde ${currentIp(req)}`)
  ok(res, systemStatusPayload())
})

async function sendRecoveryEmail(to, token, req) {
  const resetUrl = `${process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get('host')}`}/reset-password?token=${token}`
  const subject = 'Recuperación de contraseña - Sistema de tramites Lamb'
  const body = `Hola,\n\nSe solicitó restablecer tu contraseña del Sistema de tramites Lamb. Usa este enlace durante los próximos 30 minutos:\n${resetUrl}\n\nToken: ${token}\n\nSi no solicitaste este cambio, ignora este mensaje.`
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    try {
      const nodemailer = require('nodemailer')
      const transport = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: String(process.env.SMTP_SECURE || 'false') === 'true',
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      })
      await transport.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to, subject, text: body })
      audit(db, null, 'mail', null, 'smtp_enviado', `Recuperación enviada a ${to}`)
      return { sent: true, reset_url: resetUrl, subject }
    } catch (e) {
      audit(db, null, 'mail', null, 'smtp_error', `${to}: ${e.message}`)
      return { sent: false, reset_url: resetUrl, subject, preview: body, error: e.message }
    }
  }
  return { sent: false, reset_url: resetUrl, subject, preview: body }
}


// ACADEMIC SYNC INTEGRATION
function configBool(key, fallback = '0') {
  return String(getConfigValue(key, fallback)) === '1'
}

function academicConfig(includeSecret = false) {
  const tokenDb = getConfigValue('academic_api_token', '') || ''
  const staticToken = getConfigValue('academic_api_static_token', '') || process.env.ACADEMIC_API_STATIC_TOKEN || ''
  const token = tokenDb || staticToken
  const cfg = {
    enabled: configBool('academic_sync_enabled', '1'),
    source: getConfigValue('academic_sync_source', 'api') || 'api',
    sync_on_login: configBool('academic_sync_on_login', '1'),
    fallback_local: configBool('academic_sync_fallback_local', '1'),
    push_on_withdrawal: configBool('academic_sync_push_on_withdrawal', '1'),
    contract: getConfigValue('academic_api_contract', 'lamb_tramites') || 'lamb_tramites',
    auth_scheme: getConfigValue('academic_api_auth_scheme', 'raw') || 'raw',
    base_url: getConfigValue('academic_api_base_url', process.env.ACADEMIC_API_BASE_URL || 'https://www.upeu.dev/lamb-academic/backs/resources') || '',
    student_endpoint: getConfigValue('academic_api_student_endpoint', '/api/lamb-tramites/student-academic-info') || '/api/lamb-tramites/student-academic-info',
    courses_endpoint: getConfigValue('academic_api_courses_endpoint', '/api/lamb-tramites/student-academic-info') || '/api/lamb-tramites/student-academic-info',
    withdrawal_endpoint: getConfigValue('academic_api_withdrawal_endpoint', '/api/lamb-tramites/withdraw-courses') || '/api/lamb-tramites/withdraw-courses',
    timeout_ms: Number(getConfigValue('academic_api_timeout_ms', '12000') || 12000),
  }
  cfg.has_token = !!token
  cfg.token = includeSecret ? token : (token ? `${token.slice(0, 4)}••••${token.slice(-4)}` : '')
  cfg.env_token_configured = !!process.env.ACADEMIC_API_STATIC_TOKEN
  return cfg
}

function cleanBaseUrl(u) { return String(u || '').trim().replace(/\/+$/, '') }
function fillAcademicPath(template, estudiante, user, extra = {}) {
  const e = estudiante || {}
  const u = user || {}
  return String(template || '')
    .replaceAll('{codigo}', encodeURIComponent(e.codigo_estudiante || e.codigo || extra.codigo || ''))
    .replaceAll('{dni}', encodeURIComponent(e.dni || u.dni || extra.dni || ''))
    .replaceAll('{id_persona}', encodeURIComponent(e.id_persona || (100000 + Number(e.id || 0)) || ''))
    .replaceAll('{estudiante_id}', encodeURIComponent(e.id || ''))
}

async function callAcademicApi(endpointTemplate, estudiante, user, options = {}) {
  const cfg = academicConfig(true)
  const base = cleanBaseUrl(cfg.base_url)
  if (!base) throw new Error('No hay URL base configurada para la API académica')
  const endpoint = fillAcademicPath(endpointTemplate, estudiante, user, options.extra || {})
  const url = `${base}${endpoint.startsWith('/') ? endpoint : '/' + endpoint}`
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), Math.max(3000, cfg.timeout_ms || 12000))
  try {
    const headers = { Accept: 'application/json', 'Content-Type': 'application/json' }
    const explicitToken = options.token || cfg.token
    if (explicitToken) {
      headers.Authorization = (options.auth_scheme || cfg.auth_scheme) === 'bearer' ? `Bearer ${explicitToken}` : explicitToken
    }
    const r = await fetch(url, { method: options.method || 'GET', headers, body: options.body ? JSON.stringify(options.body) : undefined, signal: controller.signal })
    const text = await r.text()
    let data = null
    try { data = text ? JSON.parse(text) : {} } catch (_) { data = { raw: text } }
    if (!r.ok) throw new Error(`API académica ${r.status}: ${data?.message || text || r.statusText}`)
    return { url, status: r.status, data }
  } finally {
    clearTimeout(timeout)
  }
}

function extractCourseArray(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.data)) return payload.data
  if (Array.isArray(payload?.courses)) return payload.courses
  if (Array.isArray(payload?.cursos)) return payload.cursos
  if (Array.isArray(payload?.data?.courses)) return payload.data.courses
  if (Array.isArray(payload?.data?.cursos)) return payload.data.cursos
  if (Array.isArray(payload?.items)) return payload.items
  return []
}

function rootAcademicPayload(payload) {
  return payload?.data?.data || payload?.data || payload || {}
}
function asArray(v) {
  if (!v) return []
  return Array.isArray(v) ? v : [v]
}
function deepPick(obj, paths, fallback = null) {
  for (const pth of paths) {
    const parts = String(pth).split('.')
    let cur = obj
    for (const part of parts) cur = cur && cur[part] !== undefined ? cur[part] : undefined
    if (cur !== undefined && cur !== null && cur !== '') return cur
  }
  return fallback
}
function extractLambAcademicCourses(payload) {
  const root = rootAcademicPayload(payload)
  const cursoAlumno = asArray(root.curso_alumno || root.CURSO_ALUMNO || root.cursos_alumno || root.cursos || root.courses || root.items || root.data?.curso_alumno)
  const planCurso = asArray(root.plan_curso || root.PLAN_CURSO || root.planCurso || root.data?.plan_curso)
  const cargaCurso = asArray(root.carga_curso || root.CARGA_CURSO || root.cargaCurso || root.data?.carga_curso)
  const cursoDetalle = asArray(root.curso_detalle || root.CURSO_DETALLE || root.data?.curso_detalle)
  const byPlanCurso = new Map(planCurso.map(x => [String(deepPick(x, ['id_plan_curso','ID_PLAN_CURSO'], '')), x]))
  const byCarga = new Map(cargaCurso.map(x => [String(deepPick(x, ['id_carga_curso','ID_CARGA_CURSO'], '')), x]))
  const byDetalle = new Map(cursoDetalle.map(x => [String(deepPick(x, ['id_curso_detalle','ID_CURSO_DETALLE'], '')), x]))
  return cursoAlumno.map((ca, idx) => {
    const pc = byPlanCurso.get(String(deepPick(ca, ['id_plan_curso','ID_PLAN_CURSO'], ''))) || {}
    const cc = byCarga.get(String(deepPick(ca, ['id_carga_curso','ID_CARGA_CURSO'], ''))) || {}
    const det = byDetalle.get(String(deepPick(ca, ['id_curso_detalle','ID_CURSO_DETALLE'], deepPick(pc, ['id_curso_detalle','ID_CURSO_DETALLE'], '')))) || {}
    const merged = { ...pc, ...cc, ...det, ...ca }
    merged.id_curso_alumno = deepPick(ca, ['id_curso_alumno','ID_CURSO_ALUMNO'], deepPick(merged, ['id_curso_alumno','ID_CURSO_ALUMNO'], null))
    merged.id_plan_programa = deepPick(ca, ['id_plan_programa','ID_PLAN_PROGRAMA'], deepPick(root, ['plan_programa.id_plan_programa','plan_programa.ID_PLAN_PROGRAMA','ID_PLAN_PROGRAMA'], null))
    merged.id_plan_curso = deepPick(ca, ['id_plan_curso','ID_PLAN_CURSO'], deepPick(pc, ['id_plan_curso','ID_PLAN_CURSO'], null))
    merged.id_carga_curso = deepPick(ca, ['id_carga_curso','ID_CARGA_CURSO'], deepPick(cc, ['id_carga_curso','ID_CARGA_CURSO'], null))
    merged.id_curso_detalle = deepPick(ca, ['id_curso_detalle','ID_CURSO_DETALLE'], deepPick(pc, ['id_curso_detalle','ID_CURSO_DETALLE'], null))
    merged.id_curso = deepPick(merged, ['id_curso','ID_CURSO'], null)
    merged.codigo_curso = deepPick(merged, ['curso_codigo','codigo_curso','CODIGO_CURSO','codigo','CODIGO'], `CUR${idx+1}`)
    merged.nombre_curso = deepPick(merged, ['curso_nombre','nombre_curso','NOMBRE_CURSO','nombre','NOMBRE','curso.nombre','CURSO.NOMBRE'], `Curso ${idx+1}`)
    merged.credito = deepPick(merged, ['credito','CREDITO','creditos'], 0)
    return merged
  })
}
function inferAcademicStudentFromPayload(payload, username) {
  const root = rootAcademicPayload(payload)
  const pp = asArray(root.plan_programa || root.PLAN_PROGRAMA || root.planPrograma || root.data?.plan_programa)[0] || root.plan_programa || {}
  const alumno = root.alumno || root.student || root.estudiante || root.persona || root.user || root.usuario || {}
  return {
    username: username || deepPick(root, ['username','usuario','USER'], ''),
    codigo: deepPick(root, ['codigo','CODIGO','codigo_estudiante','CODIGO_ESTUDIANTE','alumno.codigo','student.codigo','estudiante.codigo'], ''),
    id_persona: deepPick(root, ['id_persona','ID_PERSONA','alumno.id_persona','student.id_persona','estudiante.id_persona'], null),
    id_plan_programa: deepPick(root, ['id_plan_programa','ID_PLAN_PROGRAMA','plan_programa.id_plan_programa','plan_programa.ID_PLAN_PROGRAMA'], deepPick(pp, ['id_plan_programa','ID_PLAN_PROGRAMA'], null)),
    id_programa_estudio: deepPick(root, ['id_programa_estudio','ID_PROGRAMA_ESTUDIO','plan_programa.id_programa_estudio','plan_programa.ID_PROGRAMA_ESTUDIO'], deepPick(pp, ['id_programa_estudio','ID_PROGRAMA_ESTUDIO'], null)),
    id_plan: deepPick(root, ['id_plan','ID_PLAN','plan_programa.id_plan','plan_programa.ID_PLAN'], deepPick(pp, ['id_plan','ID_PLAN'], null)),
    programa: deepPick(root, ['programa','programa_nombre','nombre_programa','NOMBRE_PROGRAMA'], ''),
    email: deepPick(alumno, ['email','correo','correo_inst','CORREO_INST'], ''),
    nombre: deepPick(alumno, ['nombre','NOMBRE'], username || 'Usuario'),
    apellidos: [deepPick(alumno, ['paterno','PATERNO'], ''), deepPick(alumno, ['materno','MATERNO'], '')].filter(Boolean).join(' '),
    dni: deepPick(alumno, ['dni','num_documento','NUM_DOCUMENTO'], ''),
  }
}

function hashText(txt) {
  return crypto.createHash('sha1').update(String(txt || '')).digest('hex')
}
function stableNumber(...parts) {
  const h = hashText(parts.filter(x => x !== undefined && x !== null).join('|'))
  return 100000 + (parseInt(h.slice(0, 10), 16) % 800000000)
}
function pick(obj, keys, fallback = null) {
  for (const k of keys) {
    if (obj && obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k]
  }
  return fallback
}

function ensureAcademicFallbackCourses(estudiante, source = 'local_fallback') {
  if (!estudiante?.id) return { total: 0, source }
  const existing = db.prepare("SELECT COUNT(*) AS c FROM acad_curso_alumno WHERE estudiante_id=? AND estado='1'").get(estudiante.id).c
  if (existing > 0) return { total: existing, source: 'local_existente' }
  const user = db.prepare('SELECT * FROM usuarios WHERE id=?').get(estudiante.usuario_id) || {}
  const prog = db.prepare('SELECT p.*, f.nombre AS facultad FROM programas p JOIN facultades f ON f.id=p.facultad_id WHERE p.id=?').get(estudiante.programa_id) || {}
  const idPersona = 100000 + Number(estudiante.id)
  const progId = 2000 + Number(estudiante.programa_id || 1)
  const planProgId = 3000 + Number(estudiante.programa_id || 1)
  const nowIso = now()
  db.prepare('INSERT OR IGNORE INTO persona (id_persona,nombre,paterno,materno,codigo,last_sync_at,sync_source) VALUES (?,?,?,?,?,?,?)').run(idPersona, user.nombre || 'Alumno', String(user.apellidos || '').split(/\s+/)[0] || '', String(user.apellidos || '').split(/\s+/).slice(1).join(' '), estudiante.codigo_estudiante, nowIso, source)
  db.prepare('INSERT OR IGNORE INTO persona_natural (id_persona,num_documento,correo,correo_inst,celular,last_sync_at,sync_source) VALUES (?,?,?,?,?,?,?)').run(idPersona, user.dni || estudiante.dni || '', user.email || '', user.email || '', user.telefono || estudiante.telefono || '', nowIso, source)
  db.prepare('INSERT OR IGNORE INTO persona_natural_alumno (id_persona,codigo_estudiante,id_plan_programa,estado,last_sync_at,sync_source) VALUES (?,?,?,?,?,?)').run(idPersona, estudiante.codigo_estudiante, planProgId, '1', nowIso, source)
  db.prepare('INSERT OR IGNORE INTO acad_programa_estudio (id_programa_estudio,nombre,nombre_corto,codigo,estado,last_sync_at,sync_source) VALUES (?,?,?,?,?,?,?)').run(progId, prog.nombre || 'Programa académico', prog.codigo || 'PROG', prog.codigo || `P${progId}`, '1', nowIso, source)
  db.prepare('INSERT OR IGNORE INTO acad_plan_programa (id_plan_programa,id_plan,id_programa_estudio,total_creditos,estado,last_sync_at,sync_source) VALUES (?,?,?,?,?,?,?)').run(planProgId, 100 + Number(estudiante.programa_id || 1), progId, 220, '1', nowIso, source)
  const base = [
    ['MAT101','Cálculo I',4], ['INF201','Programación II',4], ['INF305','Base de Datos',3], ['EST202','Estadística Aplicada',3], ['ADM110','Gestión Universitaria',2]
  ]
  const insCurso = db.prepare('INSERT OR IGNORE INTO acad_curso (id_curso,nombre,codigo,estado,last_sync_at,sync_source) VALUES (?,?,?,?,?,?)')
  const insDet = db.prepare('INSERT OR IGNORE INTO acad_curso_detalle (id_curso_detalle,id_curso,credito,hp,ht,hnp,codigo,estado,last_sync_at,sync_source) VALUES (?,?,?,?,?,?,?,?,?,?)')
  const insPlanCurso = db.prepare('INSERT OR IGNORE INTO acad_plan_curso (id_plan_curso,id_plan,id_curso_detalle,ciclo,codigo,estado,last_sync_at,sync_source) VALUES (?,?,?,?,?,?,?,?)')
  const insCarga = db.prepare('INSERT OR IGNORE INTO acad_carga_curso (id_carga_curso,id_semestre_programa,id_curso_modo,id_curso_detalle,grupo,estado_curso,codigo,cerrado,disponible,last_sync_at,sync_source) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
  const insCA = db.prepare('INSERT OR IGNORE INTO acad_curso_alumno (id_curso_alumno,id_persona,estudiante_id,id_plan_programa,id_carga_curso,id_curso_detalle,id_tipo_tramite,id_tipo_condicion,id_plan_curso,promedio,codigo,estado,observacion,last_sync_at,sync_source,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
  base.forEach((c, i) => {
    const idCurso = 4000 + i
    const idDet = 5000 + i
    const idPlanCurso = 6000 + i
    const idCarga = 7000 + estudiante.id*10 + i
    const idCA = 900000 + estudiante.id*100 + i
    insCurso.run(idCurso, c[1], c[0], '1', nowIso, source)
    insDet.run(idDet, idCurso, c[2], 2, 2, 2, c[0], '1', nowIso, source)
    insPlanCurso.run(idPlanCurso, 100 + Number(estudiante.programa_id || 1), idDet, estudiante.ciclo || 1, c[0], '1', nowIso, source)
    insCarga.run(idCarga, 20261, idPlanCurso, idDet, String.fromCharCode(65 + (estudiante.id % 3)), '1', `${c[0]}-${estudiante.codigo_estudiante}`, 'N', '1', nowIso, source)
    insCA.run(idCA, idPersona, estudiante.id, planProgId, idCarga, idDet, 1, 1, idPlanCurso, 0, `${c[0]}-${estudiante.codigo_estudiante}`, '1', `Matrícula activa sincronizada por ${source}`, nowIso, source, nowIso, nowIso)
  })
  return { total: base.length, source }
}

function upsertAcademicCoursesFromPayload(estudiante, user, courses, rawPayload, source = 'api') {
  if (!estudiante?.id) return 0
  const nowIso = now()
  const idPersona = Number(pick(rawPayload, ['id_persona','ID_PERSONA'], 100000 + Number(estudiante.id)))
  const programaId = Number(pick(rawPayload, ['id_programa_estudio','ID_PROGRAMA_ESTUDIO'], 2000 + Number(estudiante.programa_id || 1)))
  const planProgramaId = Number(pick(rawPayload, ['id_plan_programa','ID_PLAN_PROGRAMA'], 3000 + Number(estudiante.programa_id || 1)))
  const prog = db.prepare('SELECT p.*, f.nombre AS facultad FROM programas p JOIN facultades f ON f.id=p.facultad_id WHERE p.id=?').get(estudiante.programa_id) || {}
  const externalPayload = JSON.stringify(rawPayload || {})
  const h = hashText(externalPayload)
  db.prepare(`INSERT INTO persona (id_persona,nombre,paterno,materno,codigo,last_sync_at,sync_source,external_payload_json,external_hash) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id_persona) DO UPDATE SET nombre=excluded.nombre,paterno=excluded.paterno,materno=excluded.materno,codigo=excluded.codigo,last_sync_at=excluded.last_sync_at,sync_source=excluded.sync_source,external_payload_json=excluded.external_payload_json,external_hash=excluded.external_hash`)
    .run(idPersona, user.nombre || pick(rawPayload,['nombre','NOMBRE'],'Alumno'), String(user.apellidos || '').split(/\s+/)[0] || pick(rawPayload,['paterno','PATERNO'],''), String(user.apellidos || '').split(/\s+/).slice(1).join(' ') || pick(rawPayload,['materno','MATERNO'],''), estudiante.codigo_estudiante, nowIso, source, externalPayload, h)
  db.prepare(`INSERT INTO persona_natural (id_persona,num_documento,correo,correo_inst,celular,last_sync_at,sync_source,external_payload_json,external_hash) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id_persona) DO UPDATE SET num_documento=excluded.num_documento,correo=excluded.correo,correo_inst=excluded.correo_inst,celular=excluded.celular,last_sync_at=excluded.last_sync_at,sync_source=excluded.sync_source,external_payload_json=excluded.external_payload_json,external_hash=excluded.external_hash`)
    .run(idPersona, estudiante.dni || user.dni || pick(rawPayload,['num_documento','NUM_DOCUMENTO'],''), user.email || pick(rawPayload,['correo','CORREO'],''), user.email || pick(rawPayload,['correo_inst','CORREO_INST'],''), user.telefono || estudiante.telefono || pick(rawPayload,['celular','CELULAR'],''), nowIso, source, externalPayload, h)
  db.prepare(`INSERT INTO persona_natural_alumno (id_persona,codigo_estudiante,id_plan_programa,estado,last_sync_at,sync_source,external_payload_json) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(id_persona) DO UPDATE SET codigo_estudiante=excluded.codigo_estudiante,id_plan_programa=excluded.id_plan_programa,estado=excluded.estado,last_sync_at=excluded.last_sync_at,sync_source=excluded.sync_source,external_payload_json=excluded.external_payload_json`)
    .run(idPersona, estudiante.codigo_estudiante, planProgramaId, '1', nowIso, source, externalPayload)
  db.prepare(`INSERT INTO acad_programa_estudio (id_programa_estudio,nombre,nombre_corto,codigo,estado,last_sync_at,sync_source,external_payload_json,external_hash) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id_programa_estudio) DO UPDATE SET nombre=excluded.nombre,nombre_corto=excluded.nombre_corto,codigo=excluded.codigo,estado=excluded.estado,last_sync_at=excluded.last_sync_at,sync_source=excluded.sync_source,external_payload_json=excluded.external_payload_json,external_hash=excluded.external_hash`)
    .run(programaId, pick(rawPayload,['programa','programa_nombre','nombre_programa','NOMBRE_PROGRAMA'],prog.nombre || 'Programa académico'), pick(rawPayload,['programa_codigo','codigo_programa','CODIGO_PROGRAMA'],prog.codigo || 'PROG'), pick(rawPayload,['programa_codigo','codigo_programa','CODIGO_PROGRAMA'],prog.codigo || `P${programaId}`), '1', nowIso, source, externalPayload, h)
  db.prepare(`INSERT INTO acad_plan_programa (id_plan_programa,id_plan,id_programa_estudio,total_creditos,estado,last_sync_at,sync_source,external_payload_json,external_hash) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id_plan_programa) DO UPDATE SET id_plan=excluded.id_plan,id_programa_estudio=excluded.id_programa_estudio,total_creditos=excluded.total_creditos,estado=excluded.estado,last_sync_at=excluded.last_sync_at,sync_source=excluded.sync_source,external_payload_json=excluded.external_payload_json,external_hash=excluded.external_hash`)
    .run(planProgramaId, Number(pick(rawPayload,['id_plan','ID_PLAN'],100 + Number(estudiante.programa_id || 1))), programaId, Number(pick(rawPayload,['total_creditos','TOTAL_CREDITOS'],220)), '1', nowIso, source, externalPayload, h)

  const tx = db.transaction((rows) => {
    rows.forEach((raw, i) => {
      const cursoCodigo = String(pick(raw, ['curso_codigo','codigo_curso','codigo','CODIGO','CODIGO_CURSO'], `CUR${i+1}`))
      const cursoNombre = String(pick(raw, ['curso_nombre','nombre_curso','nombre','NOMBRE','NOMBRE_CURSO'], `Curso ${i+1}`))
      const idCurso = Number(pick(raw, ['id_curso','ID_CURSO'], stableNumber('curso', cursoCodigo, cursoNombre)))
      const idCursoDetalle = Number(pick(raw, ['id_curso_detalle','ID_CURSO_DETALLE'], stableNumber('detalle', idCurso, cursoCodigo)))
      const idPlanCurso = Number(pick(raw, ['id_plan_curso','ID_PLAN_CURSO'], stableNumber('plan_curso', planProgramaId, idCursoDetalle)))
      const idCargaCurso = Number(pick(raw, ['id_carga_curso','ID_CARGA_CURSO'], stableNumber('carga', estudiante.codigo_estudiante, cursoCodigo)))
      const idCursoAlumno = Number(pick(raw, ['id_curso_alumno','ID_CURSO_ALUMNO'], stableNumber('curso_alumno', estudiante.codigo_estudiante, idCargaCurso, idCursoDetalle)))
      const creditos = Number(pick(raw, ['creditos','credito','CREDITO'], 0))
      const estado = String(pick(raw, ['estado','ESTADO'], '1'))
      const rawJson = JSON.stringify(raw || {})
      const rawHash = hashText(rawJson)
      db.prepare(`INSERT INTO acad_curso (id_curso,nombre,codigo,estado,last_sync_at,sync_source,external_payload_json,external_hash) VALUES (?,?,?,?,?,?,?,?)
        ON CONFLICT(id_curso) DO UPDATE SET nombre=excluded.nombre,codigo=excluded.codigo,estado=excluded.estado,last_sync_at=excluded.last_sync_at,sync_source=excluded.sync_source,external_payload_json=excluded.external_payload_json,external_hash=excluded.external_hash`)
        .run(idCurso, cursoNombre, cursoCodigo, '1', nowIso, source, rawJson, rawHash)
      db.prepare(`INSERT INTO acad_curso_detalle (id_curso_detalle,id_curso,credito,hp,ht,hnp,codigo,estado,last_sync_at,sync_source,external_payload_json,external_hash) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id_curso_detalle) DO UPDATE SET id_curso=excluded.id_curso,credito=excluded.credito,hp=excluded.hp,ht=excluded.ht,hnp=excluded.hnp,codigo=excluded.codigo,estado=excluded.estado,last_sync_at=excluded.last_sync_at,sync_source=excluded.sync_source,external_payload_json=excluded.external_payload_json,external_hash=excluded.external_hash`)
        .run(idCursoDetalle, idCurso, creditos, Number(pick(raw,['hp','HP'],0)), Number(pick(raw,['ht','HT'],0)), Number(pick(raw,['hnp','HNP'],0)), cursoCodigo, '1', nowIso, source, rawJson, rawHash)
      db.prepare(`INSERT INTO acad_plan_curso (id_plan_curso,id_plan,id_curso_detalle,ciclo,codigo,estado,last_sync_at,sync_source,external_payload_json,external_hash) VALUES (?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id_plan_curso) DO UPDATE SET id_plan=excluded.id_plan,id_curso_detalle=excluded.id_curso_detalle,ciclo=excluded.ciclo,codigo=excluded.codigo,estado=excluded.estado,last_sync_at=excluded.last_sync_at,sync_source=excluded.sync_source,external_payload_json=excluded.external_payload_json,external_hash=excluded.external_hash`)
        .run(idPlanCurso, Number(pick(raw,['id_plan','ID_PLAN'],100 + Number(estudiante.programa_id || 1))), idCursoDetalle, Number(pick(raw,['ciclo','CICLO'],estudiante.ciclo || 1)), cursoCodigo, '1', nowIso, source, rawJson, rawHash)
      db.prepare(`INSERT INTO acad_carga_curso (id_carga_curso,id_semestre_programa,id_curso_modo,id_curso_detalle,grupo,estado_curso,codigo,cerrado,disponible,last_sync_at,sync_source,external_payload_json,external_hash) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id_carga_curso) DO UPDATE SET id_semestre_programa=excluded.id_semestre_programa,id_curso_modo=excluded.id_curso_modo,id_curso_detalle=excluded.id_curso_detalle,grupo=excluded.grupo,estado_curso=excluded.estado_curso,codigo=excluded.codigo,cerrado=excluded.cerrado,disponible=excluded.disponible,last_sync_at=excluded.last_sync_at,sync_source=excluded.sync_source,external_payload_json=excluded.external_payload_json,external_hash=excluded.external_hash`)
        .run(idCargaCurso, Number(pick(raw,['id_semestre_programa','ID_SEMESTRE_PROGRAMA'],20261)), Number(pick(raw,['id_curso_modo','ID_CURSO_MODO'],idPlanCurso)), idCursoDetalle, pick(raw,['grupo','GRUPO'],'A'), '1', String(pick(raw,['carga_codigo','codigo_carga','CODIGO_CARGA'], `${cursoCodigo}-${estudiante.codigo_estudiante}`)), String(pick(raw,['cerrado','CERRADO'],'N')), String(pick(raw,['disponible','DISPONIBLE'],'1')), nowIso, source, rawJson, rawHash)
      db.prepare(`INSERT INTO acad_curso_alumno (id_curso_alumno,id_persona,estudiante_id,id_plan_programa,id_carga_curso,id_curso_detalle,id_tipo_tramite,id_tipo_condicion,id_plan_curso,promedio,codigo,estado,fecha_fin_curso,observacion,last_sync_at,sync_source,external_payload_json,external_hash,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id_curso_alumno) DO UPDATE SET id_persona=excluded.id_persona,estudiante_id=excluded.estudiante_id,id_plan_programa=excluded.id_plan_programa,id_carga_curso=excluded.id_carga_curso,id_curso_detalle=excluded.id_curso_detalle,id_tipo_tramite=excluded.id_tipo_tramite,id_tipo_condicion=excluded.id_tipo_condicion,id_plan_curso=excluded.id_plan_curso,promedio=excluded.promedio,codigo=excluded.codigo,estado=excluded.estado,fecha_fin_curso=excluded.fecha_fin_curso,observacion=excluded.observacion,last_sync_at=excluded.last_sync_at,sync_source=excluded.sync_source,external_payload_json=excluded.external_payload_json,external_hash=excluded.external_hash,updated_at=excluded.updated_at`)
        .run(idCursoAlumno, idPersona, estudiante.id, planProgramaId, idCargaCurso, idCursoDetalle, Number(pick(raw,['id_tipo_tramite','ID_TIPO_TRAMITE'],1)), Number(pick(raw,['id_tipo_condicion','ID_TIPO_CONDICION'],1)), idPlanCurso, Number(pick(raw,['promedio','PROMEDIO'],0)), String(pick(raw,['matricula_codigo','codigo_matricula','codigo','CODIGO'], `${cursoCodigo}-${estudiante.codigo_estudiante}`)), estado, pick(raw,['fecha_fin_curso','FECHA_FIN_CURSO'],null), pick(raw,['observacion','OBSERVACION'],'Sincronizado desde API académica'), nowIso, source, rawJson, rawHash, nowIso, nowIso)
    })
  })
  tx(courses)
  return courses.length
}

async function syncStudentAcademicData(userId, reason = 'login') {
  const user = userById(userId)
  const estudiante = estudianteByUserId(userId)
  const cfg = academicConfig(true)
  if (!user || !estudiante || !cfg.enabled) return { synced:false, reason:'disabled_or_not_student' }
  const runId = db.prepare('INSERT INTO academic_sync_runs (estudiante_id,usuario_id,tipo,origen,estado,request_json,created_at) VALUES (?,?,?,?,?,?,?)')
    .run(estudiante.id, user.id, reason, cfg.source || 'local', 'en_proceso', JSON.stringify({ codigo: estudiante.codigo_estudiante, source: cfg.source }), now()).lastInsertRowid
  try {
    let total = 0
    let source = cfg.source
    let response = null
    if (cfg.source === 'api' && cfg.base_url) {
      if (cfg.contract === 'lamb_tramites') {
        const username = String(user.email || '').split('@')[0] || estudiante.codigo_estudiante
        const academicResp = await callAcademicApi(cfg.student_endpoint, estudiante, user, { method:'POST', body: { username } })
        response = { academic_info: academicResp.data }
        const inferred = inferAcademicStudentFromPayload(academicResp.data, username)
        if (inferred.codigo && inferred.codigo !== estudiante.codigo_estudiante) {
          db.prepare('UPDATE estudiantes SET codigo_estudiante=?, id_persona=COALESCE(id_persona, ?), id_plan_programa=COALESCE(id_plan_programa, ?), updated_at=? WHERE id=?')
            .run(inferred.codigo, inferred.id_persona || null, inferred.id_plan_programa || null, now(), estudiante.id)
          estudiante.codigo_estudiante = inferred.codigo
        }
        const courses = extractLambAcademicCourses(academicResp.data)
        if (!courses.length) throw new Error('La API académica LAMB no devolvió curso_alumno')
        total = upsertAcademicCoursesFromPayload(estudiante, user, courses, { ...rootAcademicPayload(academicResp.data), ...inferred, courses }, 'api_lamb_tramites')
      } else {
        const studentResp = await callAcademicApi(cfg.student_endpoint, estudiante, user).catch(e => ({ error: e.message, data: null }))
        const coursesResp = await callAcademicApi(cfg.courses_endpoint, estudiante, user)
        response = { student: studentResp.data || studentResp, courses: coursesResp.data }
        const courses = extractCourseArray(coursesResp.data)
        if (!courses.length) throw new Error('La API académica no devolvió cursos')
        total = upsertAcademicCoursesFromPayload(estudiante, user, courses, { ...(studentResp.data || {}), courses }, 'api')
      }
    } else {
      const fallback = ensureAcademicFallbackCourses(estudiante, 'local')
      total = fallback.total
      source = fallback.source
      response = { local: true, total }
    }
    db.prepare('UPDATE estudiantes SET updated_at=? WHERE id=?').run(now(), estudiante.id)
    const pgMirror = await postgresMirror.mirrorStudentFromSqlite(db, estudiante.id).catch(e => ({ enabled:true, mirrored:false, error:e.message }))
    db.prepare('UPDATE academic_sync_runs SET estado=?,response_json=?,total_cursos=?,finished_at=? WHERE id=?').run('ok', JSON.stringify({ ...(response || {}), postgres_mirror: pgMirror }), total, now(), runId)
    return { synced:true, total, source, run_id: runId, postgres_mirror: pgMirror }
  } catch (e) {
    let fallback = null
    if (cfg.fallback_local) fallback = ensureAcademicFallbackCourses(estudiante, 'fallback_api_error')
    const pgMirror = fallback ? await postgresMirror.mirrorStudentFromSqlite(db, estudiante.id).catch(x => ({ enabled:true, mirrored:false, error:x.message })) : null
    db.prepare('UPDATE academic_sync_runs SET estado=?,error=?,response_json=?,total_cursos=?,finished_at=? WHERE id=?').run(fallback ? 'fallback_local' : 'error', e.message, JSON.stringify({ fallback, postgres_mirror: pgMirror }), fallback?.total || 0, now(), runId)
    return { synced:!!fallback, fallback:!!fallback, total:fallback?.total || 0, error:e.message, run_id: runId, postgres_mirror: pgMirror }
  }
}

async function dispatchAcademicWithdrawalJob(jobId) {
  const job = db.prepare('SELECT * FROM oracle_sync_jobs WHERE id=?').get(jobId)
  if (!job) return { ok:false, message:'Job no encontrado' }
  const cfg = academicConfig(true)
  if (!cfg.enabled || !cfg.push_on_withdrawal || cfg.source !== 'api' || !cfg.base_url || !cfg.withdrawal_endpoint) {
    db.prepare('UPDATE oracle_sync_jobs SET estado=?,resultado=? WHERE id=?').run('pendiente_servicio', 'No hay API académica configurada para push automático. SQL/payload queda en cola.', jobId)
    return { ok:false, queued:true, message:'Sin API configurada; queda pendiente en cola' }
  }
  try {
    const solicitud = db.prepare(`SELECT s.*,e.codigo_estudiante,u.dni,u.email,u.nombre,u.apellidos FROM solicitudes s JOIN estudiantes e ON e.id=s.estudiante_id JOIN usuarios u ON u.id=e.usuario_id WHERE s.id=?`).get(job.solicitud_id)
    const payload = JSON.parse(job.payload_json || '{}')
    const body = cfg.contract === 'lamb_tramites' ? (payload.external_body || { codigo: solicitud?.codigo_estudiante, id_curso_alumno: payload.id_curso_alumno || [] }) : payload
    const r = await callAcademicApi(cfg.withdrawal_endpoint, solicitud || {}, solicitud || {}, { method:'POST', body })
    db.prepare('UPDATE oracle_sync_jobs SET estado=?,resultado=?,processed_at=? WHERE id=?').run('sincronizado', JSON.stringify({ status:r.status, data:r.data }), now(), jobId)
    if (job.solicitud_id) db.prepare("UPDATE solicitudes SET sync_estado='sincronizado_externo',updated_at=? WHERE id=?").run(now(), job.solicitud_id)
    return { ok:true, status:r.status, data:r.data }
  } catch (e) {
    db.prepare('UPDATE oracle_sync_jobs SET estado=?,resultado=? WHERE id=?').run('error', e.message, jobId)
    if (job.solicitud_id) db.prepare("UPDATE solicitudes SET sync_estado='error_sync',updated_at=? WHERE id=?").run(now(), job.solicitud_id)
    return { ok:false, error:e.message }
  }
}


// OAuth2 / autenticación institucional UPeU
function envTrim(name, fallback = '') {
  const v = process.env[name]
  return v == null ? fallback : String(v).trim()
}
function oauthConfig() {
  const base = envTrim('OAUTH2_ISSUER', envTrim('OAUTH2_BASE_URL', 'https://oauth.upeu.edu.pe')).replace(/\/+$/, '')
  const explicitTokenUrl = envTrim('OAUTH2_TOKEN_URL', '')
  const explicitUserinfoUrl = envTrim('OAUTH2_USERINFO_URL', '')
  return {
    mode: envTrim('AUTH_MODE', 'local'),
    issuer: base,
    authorization_url: envTrim('OAUTH2_AUTHORIZATION_URL', `${base}/oauth/authorize`),
    // UPeU PROD usa /oauth/token/. No volver a /o/token si hay token_url configurado.
    token_url: explicitTokenUrl || `${base}/oauth/token/`,
    // Si no se configura userinfo, se decodifica el access_token y/o se usa username.
    userinfo_url: explicitUserinfoUrl,
    introspect_url: envTrim('OAUTH2_INTROSPECT_URL', `${base}/oauth/introspect/`),
    client_id: envTrim('OAUTH2_CLIENT_ID', ''),
    client_secret: envTrim('OAUTH2_CLIENT_SECRET', ''),
    redirect_uri: envTrim('OAUTH2_REDIRECT_URI', `${envTrim('PUBLIC_BASE_URL', 'http://localhost:39580')}/oauth2/callback`),
    scopes: envTrim('OAUTH2_SCOPES', ''),
    login_flow: envTrim('OAUTH2_LOGIN_FLOW', (envTrim('AUTH_MODE', '') === 'oauth2_password' ? 'password' : 'authorization_code')),
    local_fallback: envTrim('AUTH_LOCAL_FALLBACK', '1') === '1',
    client_auth_style: envTrim('OAUTH2_CLIENT_AUTH_STYLE', 'form').toLowerCase(),
  }
}
async function oauthExchangeCode(code, redirectUri) {
  const cfg = oauthConfig()
  if (!cfg.client_id || !cfg.client_secret || !cfg.token_url) throw new Error('OAuth2 incompleto: client_id, client_secret o token_url no configurado')
  const form = new URLSearchParams()
  form.set('grant_type', 'authorization_code')
  form.set('code', code)
  form.set('redirect_uri', redirectUri || cfg.redirect_uri)
  form.set('client_id', cfg.client_id)
  form.set('client_secret', cfg.client_secret)
  const r = await fetch(cfg.token_url, { method:'POST', headers:{ Accept:'application/json', 'Content-Type':'application/x-www-form-urlencoded' }, body: form })
  const text = await r.text()
  let data = null
  try { data = text ? JSON.parse(text) : {} } catch (_) { data = { raw:text } }
  if (!r.ok) throw new Error(`OAuth2 token ${r.status}: ${data?.message || text || r.statusText}`)
  return data
}

async function oauthPasswordGrant(username, password) {
  const cfg = oauthConfig()
  if (!cfg.client_id || !cfg.token_url) throw new Error('OAuth2 incompleto: client_id o token_url no configurado')
  const form = new URLSearchParams()
  form.set('grant_type', envTrim('OAUTH2_PASSWORD_GRANT_TYPE', 'password'))
  form.set('username', String(username || '').trim())
  form.set('password', String(password || ''))
  if (cfg.client_auth_style !== 'basic') {
    // UPeU validado por curl: client_id y client_secret dentro del form-urlencoded.
    form.set('client_id', cfg.client_id)
    if (cfg.client_secret) form.set('client_secret', cfg.client_secret)
  }
  if (cfg.scopes) form.set('scope', cfg.scopes)

  const headers = { Accept:'application/json', 'Content-Type':'application/x-www-form-urlencoded' }
  if (cfg.client_auth_style === 'basic' && cfg.client_secret) {
    headers.Authorization = 'Basic ' + Buffer.from(`${cfg.client_id}:${cfg.client_secret}`).toString('base64')
  }

  console.log(`[auth-oauth] password_grant token_url=${cfg.token_url} client_id=${cfg.client_id ? cfg.client_id.slice(0, 6) + '...' : 'NO_CONFIG'} auth_style=${cfg.client_auth_style}`)
  const r = await fetch(cfg.token_url, { method:'POST', headers, body: form })
  const text = await r.text()
  let data = null
  try { data = text ? JSON.parse(text) : {} } catch (_) { data = { raw:text } }
  if (!r.ok) {
    const msg = data?.error_description || data?.message || data?.error || text || r.statusText
    throw new Error(`OAuth2 ${cfg.token_url} ${r.status}: ${msg}`)
  }
  return data
}

async function oauthUserInfo(accessToken) {
  const cfg = oauthConfig()
  const headers = { Accept:'application/json', Authorization:`Bearer ${accessToken}` }
  if (cfg.userinfo_url) {
    try {
      const r = await fetch(cfg.userinfo_url, { headers })
      const text = await r.text()
      let data = null
      try { data = text ? JSON.parse(text) : {} } catch (_) { data = { raw:text } }
      if (r.ok && data && Object.keys(data).length) return data
    } catch (_) {}
  }
  if (cfg.introspect_url) {
    const form = new URLSearchParams(); form.set('token', accessToken)
    const r = await fetch(cfg.introspect_url, { method:'POST', headers:{ Accept:'application/json', 'Content-Type':'application/x-www-form-urlencoded', Authorization:`Bearer ${accessToken}` }, body: form })
    const text = await r.text()
    let data = null
    try { data = text ? JSON.parse(text) : {} } catch (_) { data = { raw:text } }
    if (!r.ok) throw new Error(`OAuth2 introspect ${r.status}: ${data?.message || text || r.statusText}`)
    return data
  }
  return {}
}
function normalizeOAuthUser(raw) {
  const data = rootAcademicPayload(raw)
  const username = String(deepPick(data, ['username','user.username','usuario','data.username','preferred_username','nickname','name','access_token_claims.username','access_token_claims.user','access_token_claims.usuario'], '') || '').trim()
  const email = String(deepPick(data, ['email','correo','correo_inst','CORREO_INST','user.email','data.email','access_token_claims.email'], username ? `${username}@upeu.edu.pe` : '') || '').trim().toLowerCase()
  const nombre = String(deepPick(data, ['nombre','NOMBRE','first_name','given_name','user.nombre','data.nombre'], username || 'Usuario') || '').trim()
  const apellidos = String(deepPick(data, ['apellidos','paterno','PATERNO','family_name','user.apellidos','data.apellidos'], '') || '').trim()
  const dni = String(deepPick(data, ['dni','num_documento','NUM_DOCUMENTO','document_number'], '') || '').trim()
  const codigo = String(deepPick(data, ['codigo','codigo_estudiante','CODIGO_ESTUDIANTE','student_code'], '') || '').trim()
  return { username, email: email || `${username || crypto.randomBytes(4).toString('hex')}@upeu.edu.pe`, nombre, apellidos, dni, codigo, raw:data }
}
// Roles privilegiados forzados por email (o por @username), para que ciertos
// correos institucionales conserven su rol staff aunque ingresen por OAuth.
// Configurable vía sistema_config 'privileged_role_map' o env PRIVILEGED_ROLE_MAP.
// Formato: "abel.sangama@upeu.edu.pe:admin, ruth.salazar@upeu.edu.pe:admin".
function privilegedRoleFor(email, username) {
  const raw = getConfigValue('privileged_role_map', process.env.PRIVILEGED_ROLE_MAP || 'abel.sangama@upeu.edu.pe:admin')
  if (!raw) return null
  const e = String(email || '').trim().toLowerCase()
  const u = String(username || '').trim().toLowerCase()
  for (const pair of String(raw).split(/[,;\n]+/)) {
    const [keyRaw, rolRaw] = pair.split(':').map(s => (s || '').trim().toLowerCase())
    if (!keyRaw || !rolRaw) continue
    const key = keyRaw.includes('@') ? keyRaw : `${keyRaw}@upeu.edu.pe`
    if (e === key || (u && u === keyRaw)) {
      if (STAFF_ROLES.includes(rolRaw)) return rolRaw
    }
  }
  return null
}

function upsertOAuthLocalUser(profile, provider = 'oauth2') {
  const email = profile.email || `${profile.username}@upeu.edu.pe`
  let user = db.prepare(`SELECT * FROM usuarios WHERE lower(email)=lower(?) OR lower(COALESCE(external_username,''))=lower(?) LIMIT 1`).get(email, profile.username || '')
  const fakePass = bcrypt.hashSync(crypto.randomBytes(20).toString('hex'), 10)
  const forcedRole = privilegedRoleFor(email, profile.username)
  if (!user) {
    const initialRole = forcedRole || 'estudiante'
    const initialCargo = forcedRole ? 'Administrador del Sistema' : 'Alumno'
    const initialUnidad = forcedRole ? 'DTI' : 'Académico'
    const id = db.prepare(`INSERT INTO usuarios (nombre,apellidos,email,password,rol,dni,cargo,unidad,activo,external_auth_provider,external_username,external_payload_json,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(profile.nombre || profile.username || 'Usuario', profile.apellidos || '', email, fakePass, initialRole, profile.dni || null, initialCargo, initialUnidad, 1, provider, profile.username || null, JSON.stringify(profile.raw || {}), now(), now()).lastInsertRowid
    user = db.prepare('SELECT * FROM usuarios WHERE id=?').get(id)
  } else {
    // Si el email está en la lista privilegiada y su rol actual no es staff, se restaura.
    const keepRole = forcedRole && !STAFF_ROLES.includes(user.rol) ? forcedRole : user.rol
    db.prepare(`UPDATE usuarios SET nombre=COALESCE(NULLIF(?,''),nombre),apellidos=COALESCE(NULLIF(?,''),apellidos),dni=COALESCE(NULLIF(?,''),dni),rol=?,external_auth_provider=?,external_username=?,external_payload_json=?,updated_at=? WHERE id=?`)
      .run(profile.nombre || '', profile.apellidos || '', profile.dni || '', keepRole, provider, profile.username || null, JSON.stringify(profile.raw || {}), now(), user.id)
    user = db.prepare('SELECT * FROM usuarios WHERE id=?').get(user.id)
  }
  if (user.rol === 'estudiante') ensureStudentForExternalUser(user, profile)
  return userById(user.id)
}
function ensureStudentForExternalUser(user, profile = {}) {
  let est = estudianteByUserId(user.id)
  const programaId = db.prepare('SELECT id FROM programas WHERE activo=1 ORDER BY id LIMIT 1').get()?.id || 1
  const codigo = profile.codigo || profile.username || String(user.email || '').split('@')[0]
  if (!est) {
    db.prepare(`INSERT INTO estudiantes (usuario_id,programa_id,codigo_estudiante,dni,telefono,campus,ciclo,plan,semestre,estado,username_academico,id_persona,id_plan_programa)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(user.id, programaId, codigo, profile.dni || user.dni || null, user.telefono || null, 'Lima', 1, 'Plan sincronizado', '2026-1', 'activo', profile.username || codigo, profile.id_persona || null, profile.id_plan_programa || null)
  } else {
    db.prepare("UPDATE estudiantes SET codigo_estudiante=COALESCE(NULLIF(?,''),codigo_estudiante),username_academico=COALESCE(NULLIF(?,''),username_academico),id_persona=COALESCE(?,id_persona),id_plan_programa=COALESCE(?,id_plan_programa),updated_at=? WHERE id=?")
      .run(codigo, profile.username || codigo, profile.id_persona || null, profile.id_plan_programa || null, now(), est.id)
  }
  return estudianteByUserId(user.id)
}
async function loginExternalProfile(profile, provider, req, res) {
  if (!isSystemEnabled()) return err(res, systemStatusPayload().message || 'El sistema se encuentra temporalmente inhabilitado.', 423)
  const user = upsertOAuthLocalUser(profile, provider)
  let academic_sync = null
  if (user.rol === 'estudiante' && configBool('academic_sync_on_login', '1')) academic_sync = await syncStudentAcademicData(user.id, `${provider}_login`).catch(e => ({ synced:false, error:e.message }))
  const safeUser = userById(user.id)
  const estudiante = safeUser.rol === 'estudiante' ? estudianteByUserId(safeUser.id) : null
  audit(db, safeUser.id, 'auth', safeUser.id, provider + '_login', `Ingreso ${provider} desde ${currentIp(req)}${academic_sync ? ' · sync académico: ' + (academic_sync.synced ? 'ok' : 'pendiente/error') : ''}`)
  return ok(res, { token: makeToken(safeUser), refresh_token: makeRefreshToken(safeUser), expires_in: JWT_EXPIRES_SECONDS, user: safeUser, estudiante, academic_sync })
}
// AUTH PROVIDER SPACE: local, oauth2 o autenticación propia sin aislarse del ecosistema UPeU.
app.get('/api/auth/provider-config', (_, res) => {
  const cfg = oauthConfig()
  ok(res, {
    mode: process.env.AUTH_MODE || 'local',
    oauth2: {
      enabled: ['oauth2','oauth2_password'].includes(process.env.AUTH_MODE || 'local'),
      issuer: cfg.issuer,
      authorization_url: cfg.authorization_url,
      token_url_configured: !!cfg.token_url,
      userinfo_url_configured: !!cfg.userinfo_url,
      introspect_url_configured: !!cfg.introspect_url,
      client_id_configured: !!cfg.client_id,
      redirect_uri: cfg.redirect_uri,
      login_flow: cfg.login_flow,
      password_grant_enabled: cfg.login_flow === 'password' || (process.env.AUTH_MODE || '') === 'oauth2_password',
      local_fallback: cfg.local_fallback,
      client_auth_style: cfg.client_auth_style,
      token_url: cfg.token_url,
    },
    custom: {
      enabled: (process.env.AUTH_MODE || 'local') === 'custom',
      login_url_configured: !!process.env.CUSTOM_AUTH_LOGIN_URL,
      me_url_configured: !!process.env.CUSTOM_AUTH_ME_URL,
    }
  })
})

app.get('/api/auth/oauth2/login-url', (req, res) => {
  const cfg = oauthConfig()
  if ((process.env.AUTH_MODE || 'local') !== 'oauth2') return err(res, 'OAuth2 no esta habilitado', 422)
  if (!cfg.authorization_url || !cfg.client_id || !cfg.redirect_uri) return err(res, 'OAuth2 incompleto: falta authorization_url, client_id o redirect_uri', 422)
  const state = crypto.randomBytes(16).toString('hex')
  const url = new URL(cfg.authorization_url)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', cfg.client_id)
  url.searchParams.set('redirect_uri', cfg.redirect_uri)
  if (cfg.scopes) url.searchParams.set('scope', cfg.scopes)
  url.searchParams.set('state', state)
  ok(res, { url: url.toString(), state })
})

app.post('/api/auth/oauth2/callback', async (req, res) => {
  if ((process.env.AUTH_MODE || 'local') !== 'oauth2') return err(res, 'OAuth2 no esta habilitado', 422)
  const code = String(req.body?.code || '').trim()
  const redirectUri = String(req.body?.redirect_uri || oauthConfig().redirect_uri)
  if (!code) return err(res, 'Código OAuth2 requerido', 422)
  try {
    const token = await oauthExchangeCode(code, redirectUri)
    const rawProfile = await oauthUserInfo(token.access_token || token.token || '')
    const profile = normalizeOAuthUser({ ...rawProfile, access_token_claims: token })
    return loginExternalProfile(profile, 'oauth2', req, res)
  } catch (e) {
    audit(db, null, 'auth', null, 'oauth2_error', e.message)
    return err(res, e.message || 'No se pudo completar OAuth2', 401)
  }
})

// Login con token externo ya validado por el ecosistema LAMB/Laravel.
// Útil cuando otra app hace OAuth y entrega el token de UserSession en Authorization.
app.post('/api/auth/external-token', async (req, res) => {
  const accessToken = String(req.body?.token || req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()
  if (!accessToken) return err(res, 'Token externo requerido', 422)
  try {
    let profileRaw = {}
    if (process.env.CUSTOM_AUTH_ME_URL) {
      const r = await fetch(process.env.CUSTOM_AUTH_ME_URL, { headers:{ Accept:'application/json', Authorization: accessToken } })
      const txt = await r.text(); try { profileRaw = txt ? JSON.parse(txt) : {} } catch (_) { profileRaw = { raw:txt } }
      if (!r.ok) throw new Error(profileRaw?.message || txt || 'Token externo no válido')
    } else {
      profileRaw = { username: req.body?.username || req.body?.email || 'external-user', email: req.body?.email }
    }
    const profile = normalizeOAuthUser(profileRaw)
    return loginExternalProfile(profile, 'custom', req, res)
  } catch (e) {
    return err(res, e.message || 'Token externo no válido', 401)
  }
})

// AUTH
app.post('/api/auth/login', async (req, res) => {
  const username = String(req.body.username || req.body.email || '').trim()
  const emailOrUsername = username.toLowerCase()
  const password = String(req.body.password || '')
  if (!isSystemEnabled()) return err(res, systemStatusPayload().message || 'El sistema se encuentra temporalmente inhabilitado.', 423)
  if (!username || !password) return err(res, 'Usuario y contraseña son obligatorios', 422)

  const cfg = oauthConfig()
  const usePasswordGrant = (process.env.AUTH_MODE || 'local') === 'oauth2_password' || ((process.env.AUTH_MODE || '') === 'oauth2' && cfg.login_flow === 'password')
  if (usePasswordGrant) {
    try {
      if (process.env.AUTH_DEBUG === '1') console.log(`[auth] intentando OAuth password grant user=${username} token_url=${cfg.token_url} fallback=${cfg.local_fallback ? '1' : '0'}`)
      const tokenData = await oauthPasswordGrant(username, password)
      let rawProfile = {}
      try { rawProfile = await oauthUserInfo(tokenData.access_token || tokenData.token || '') } catch (_) { rawProfile = {} }
      const profile = normalizeOAuthUser({ ...rawProfile, access_token_claims: { ...tokenData, username } })
      if (!profile.username) profile.username = username
      if (!profile.email) profile.email = `${username}@upeu.edu.pe`
      return loginExternalProfile(profile, 'oauth2_password', req, res)
    } catch (e) {
      console.warn('[auth] OAuth password grant falló:', e.message)
      audit(db, null, 'auth', null, 'oauth2_password_error', e.message)
      if (!cfg.local_fallback) return err(res, e.message || 'No se pudo iniciar sesión con OAuth institucional', 401)
      // Si AUTH_LOCAL_FALLBACK=1 permite ingresar usuarios seed/admin aunque OAuth no responda.
    }
  }

  const user = db.prepare(`SELECT * FROM usuarios
    WHERE (lower(email)=? OR lower(COALESCE(external_username,''))=? OR lower(COALESCE(email,''))=lower(? || '@upeu.edu.pe'))
      AND activo=1 LIMIT 1`).get(emailOrUsername, emailOrUsername, emailOrUsername)
  if (!user || !bcrypt.compareSync(password, user.password)) return err(res, 'Credenciales incorrectas', 401)

  let academic_sync = null
  if (user.rol === 'estudiante' && configBool('academic_sync_on_login', '1')) {
    academic_sync = await syncStudentAcademicData(user.id, 'login').catch(e => ({ synced:false, error:e.message }))
  }
  const token = makeToken(user)
  const refresh_token = makeRefreshToken(user)
  const safeUser = userById(user.id)
  const estudiante = user.rol === 'estudiante' ? estudianteByUserId(user.id) : null
  audit(db, user.id, 'auth', user.id, 'login', `Ingreso desde ${currentIp(req)}${academic_sync ? ' · sync académico: ' + (academic_sync.synced ? 'ok' : 'pendiente/error') : ''}`)
  ok(res, { token, refresh_token, expires_in: JWT_EXPIRES_SECONDS, user: safeUser, estudiante, academic_sync })
})

app.get('/api/auth/me', requireAuth, (req, res) => {
  ok(res, req.session)
})

app.post('/api/auth/refresh', (req, res) => {
  const refresh = String(req.body.refresh_token || '')
  const payload = verifyJwt(refresh)
  if (!payload || payload.typ !== 'refresh') return err(res, 'Refresh token inválido o expirado', 401)
  const user = userById(payload.id)
  if (!user) return err(res, 'Usuario inactivo', 401)
  ok(res, { token: makeToken(user), refresh_token: makeRefreshToken(user), expires_in: JWT_EXPIRES_SECONDS, user, estudiante: user.rol === 'estudiante' ? estudianteByUserId(user.id) : null })
})

app.post('/api/auth/logout', requireAuth, (req, res) => {
  const payload = readToken(req)
  if (payload?.jti) {
    const exp = payload.exp ? new Date(payload.exp * 1000).toISOString() : new Date(Date.now() + 3600000).toISOString()
    db.prepare('INSERT OR IGNORE INTO auth_revoked_tokens (jti,usuario_id,expires_at,created_at) VALUES (?,?,?,?)').run(payload.jti, req.session.user.id, exp, now())
  }
  audit(db, req.session.user.id, 'auth', req.session.user.id, 'logout', `Cierre de sesión desde ${currentIp(req)}`)
  ok(res, { message: 'Sesión cerrada' })
})


app.put('/api/auth/profile', requireAuth, (req, res) => {
  const userId = req.session.user.id
  const nombre = String(req.body.nombre || req.session.user.nombre || '').trim()
  const apellidos = String(req.body.apellidos || req.session.user.apellidos || '').trim()
  const telefono = req.body.telefono || null
  const dni = req.body.dni || null
  db.prepare('UPDATE usuarios SET nombre=?,apellidos=?,telefono=?,dni=?,updated_at=? WHERE id=?').run(nombre, apellidos, telefono, dni, now(), userId)
  if (req.body.password) {
    const password = String(req.body.password || '').trim()
    if (password.length < 6) return err(res, 'La contraseña debe tener al menos 6 caracteres', 422)
    db.prepare('UPDATE usuarios SET password=?,updated_at=? WHERE id=?').run(bcrypt.hashSync(password, 10), now(), userId)
  }
  audit(db, userId, 'usuarios', userId, 'actualizar_perfil', 'Perfil actualizado por el usuario')
  ok(res, { user: userById(userId), message:'Perfil actualizado' })
})

app.post('/api/auth/forgot-password', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase()
  if (!email) return err(res, 'Correo requerido', 422)
  const user = db.prepare('SELECT id,email FROM usuarios WHERE lower(email)=? AND activo=1').get(email)
  // Respuesta neutra, pero en modo demo devuelve token si existe usuario para poder probar sin correo SMTP.
  if (!user) return ok(res, { message:'Si el correo existe, se generará un enlace de recuperación.' })
  const token = crypto.randomBytes(24).toString('hex')
  const expires = new Date(Date.now() + 30 * 60000).toISOString()
  db.prepare('INSERT INTO password_reset_tokens (token,usuario_id,expires_at,created_at) VALUES (?,?,?,?)').run(token, user.id, expires, now())
  audit(db, user.id, 'password_reset_tokens', null, 'crear', 'Token de recuperación solicitado')
  sendRecoveryEmail(user.email, token, req).then(mail => {
    const payload = { message: mail.sent ? 'Se envió un enlace de recuperación al correo institucional.' : 'Token de recuperación generado. Configura SMTP_HOST/SMTP_USER/SMTP_PASS para envío real.', expires_at: expires }
    if (!mail.sent || String(process.env.RECOVERY_EXPOSE_TOKEN || '1') === '1') { payload.token = token; payload.reset_url = mail.reset_url }
    ok(res, payload)
  }).catch(() => ok(res, { message:'Token generado. No se pudo enviar correo; revisa SMTP.', token, expires_at: expires }))
})

app.post('/api/auth/reset-password', (req, res) => {
  const token = String(req.body.token || '').trim()
  const password = String(req.body.password || '').trim()
  if (!token || password.length < 6) return err(res, 'Token y contraseña mínima de 6 caracteres son obligatorios', 422)
  const row = db.prepare('SELECT * FROM password_reset_tokens WHERE token=? AND usado=0').get(token)
  if (!row || new Date(row.expires_at).getTime() < Date.now()) return err(res, 'Token inválido o expirado', 410)
  db.prepare('UPDATE usuarios SET password=?,updated_at=? WHERE id=?').run(bcrypt.hashSync(password,10), now(), row.usuario_id)
  db.prepare('UPDATE password_reset_tokens SET usado=1 WHERE token=?').run(token)
  audit(db, row.usuario_id, 'usuarios', row.usuario_id, 'reset_password_publico', 'Contraseña restablecida con token')
  ok(res, { message:'Contraseña actualizada. Ya puedes iniciar sesión.' })
})

// DASHBOARD
app.get('/api/dashboard', requireAuth, (req, res) => {
  const { user, estudiante } = req.session
  let eId = parseInt(req.query.estudiante_id, 10)
  if (!eId && estudiante) eId = estudiante.id
  if (!eId) eId = 1

  const misSolicitudes = db.prepare(`
    SELECT s.id,s.codigo_solicitud,s.estado,s.prioridad,s.created_at,s.fecha_estimada,s.progreso,
           d.nombre AS tipo_documento, c.nombre AS categoria
    FROM solicitudes s
    JOIN documentos_servicio d ON s.documento_servicio_id=d.id
    JOIN categorias c ON d.categoria_id=c.id
    WHERE s.estudiante_id=? AND COALESCE(s.activo,1)=1 ORDER BY s.created_at DESC LIMIT 6`).all(eId)

  const stats = {
    total: db.prepare('SELECT COUNT(*) AS c FROM solicitudes WHERE COALESCE(activo,1)=1 AND estudiante_id=?').get(eId).c,
    en_proceso: db.prepare("SELECT COUNT(*) AS c FROM solicitudes WHERE COALESCE(activo,1)=1 AND estudiante_id=? AND estado IN ('en_proceso','en_revision')").get(eId).c,
    aprobadas: db.prepare("SELECT COUNT(*) AS c FROM solicitudes WHERE COALESCE(activo,1)=1 AND estudiante_id=? AND estado IN ('aprobada','emitida','entregada')").get(eId).c,
    pagos_pendientes: db.prepare("SELECT COUNT(*) AS c FROM solicitudes WHERE COALESCE(activo,1)=1 AND estudiante_id=? AND estado_pago='pendiente'").get(eId).c,
  }
  const admin_stats = {
    total: db.prepare('SELECT COUNT(*) AS c FROM solicitudes WHERE COALESCE(activo,1)=1').get().c,
    pendientes: db.prepare("SELECT COUNT(*) AS c FROM solicitudes WHERE COALESCE(activo,1)=1 AND estado='enviada'").get().c,
    en_revision: db.prepare("SELECT COUNT(*) AS c FROM solicitudes WHERE COALESCE(activo,1)=1 AND estado IN ('en_proceso','en_revision')").get().c,
    aprobados: db.prepare("SELECT COUNT(*) AS c FROM solicitudes WHERE COALESCE(activo,1)=1 AND estado IN ('aprobada','emitida','entregada')").get().c,
    urgentes: db.prepare("SELECT COUNT(*) AS c FROM solicitudes WHERE COALESCE(activo,1)=1 AND prioridad='urgente'").get().c,
  }
  const notificaciones = db.prepare('SELECT * FROM notificaciones WHERE usuario_id=? ORDER BY created_at DESC LIMIT 5').all(user.id)
  ok(res, { mis_solicitudes: misSolicitudes, stats, admin_stats, notificaciones })
})

// SOLICITUDES
app.get('/api/solicitudes', requireAuth, (req, res) => {
  const { estado, campus, buscar, page = 1 } = req.query
  const limit = 15
  const currentPage = Math.max(1, parseInt(page, 10) || 1)
  const offset = (currentPage - 1) * limit

  let where = 'COALESCE(s.activo,1)=1'
  const params = []
  const { user, estudiante } = req.session

  if (estado) { where += ' AND s.estado=?'; params.push(estado) }
  if (campus) { where += ' AND s.campus=?'; params.push(campus) }

  const requestedStudent = parseInt(req.query.estudiante_id, 10)
  if (isStaff(user)) {
    if (requestedStudent) { where += ' AND s.estudiante_id=?'; params.push(requestedStudent) }
  } else if (estudiante) {
    where += ' AND s.estudiante_id=?'; params.push(estudiante.id)
  }

  if (buscar) {
    where += ' AND (u.nombre LIKE ? OR u.apellidos LIKE ? OR s.codigo_solicitud LIKE ? OR d.nombre LIKE ? OR e.codigo_estudiante LIKE ?)'
    const q = `%${buscar}%`; params.push(q, q, q, q, q)
  }

  const sql = `
    SELECT s.*,
           u.nombre, u.apellidos, p.nombre AS programa,
           d.nombre AS documento, c.nombre AS categoria
    FROM solicitudes s
    JOIN estudiantes e ON s.estudiante_id=e.id
    JOIN usuarios u ON e.usuario_id=u.id
    JOIN programas p ON e.programa_id=p.id
    JOIN documentos_servicio d ON s.documento_servicio_id=d.id
    JOIN categorias c ON d.categoria_id=c.id
    WHERE ${where} ORDER BY s.created_at DESC`

  const allRows = db.prepare(sql).all(...params)
  const total = allRows.length
  const rows = allRows.slice(offset, offset + limit)

  ok(res, {
    data: rows,
    total,
    current_page: currentPage,
    last_page: Math.max(1, Math.ceil(total / limit)),
    per_page: limit,
  })
})

app.get('/api/solicitudes/:id', requireAuth, (req, res) => {
  const solicitud = db.prepare(`
    SELECT s.*,
           u.nombre, u.apellidos, u.email, u.dni, u.telefono,
           p.nombre AS programa, p.codigo AS programa_codigo,
           f.nombre AS facultad,
           e.codigo_estudiante, e.ciclo, e.plan, e.semestre,
           d.nombre AS documento, d.codigo AS documento_codigo, d.costo, d.responsable, d.dias_habiles,
           c.nombre AS categoria
    FROM solicitudes s
    JOIN estudiantes e ON s.estudiante_id=e.id
    JOIN usuarios u ON e.usuario_id=u.id
    JOIN programas p ON e.programa_id=p.id
    JOIN facultades f ON p.facultad_id=f.id
    JOIN documentos_servicio d ON s.documento_servicio_id=d.id
    JOIN categorias c ON d.categoria_id=c.id
    WHERE s.id=?`).get(req.params.id)

  if (!solicitud) return err(res, 'No encontrada', 404)
  const { user, estudiante } = req.session
  if (!isStaff(user) && estudiante && solicitud.estudiante_id !== estudiante.id) return err(res, 'No autorizado', 403)

  const historial = db.prepare(`SELECT h.*,u.nombre AS usuario_nombre,u.apellidos AS usuario_apellidos FROM historial_solicitud h LEFT JOIN usuarios u ON h.usuario_id=u.id WHERE h.solicitud_id=? ORDER BY h.fecha_accion ASC`).all(req.params.id)
  const comentarios = db.prepare(`SELECT c.*,u.nombre,u.apellidos,u.cargo FROM comentarios_solicitud c JOIN usuarios u ON c.usuario_id=u.id WHERE c.solicitud_id=? ORDER BY c.created_at ASC`).all(req.params.id)
  createSolicitudWorkflow(req.params.id)
  const requisitos = db.prepare(`
    SELECT r.*,COALESCE(sr.estado,CASE WHEN r.tipo='automatico' THEN 'aprobado' ELSE 'pendiente' END) AS estado_validacion,
           sr.fuente,sr.validado_at,sr.observacion AS observacion_validacion,
           u.nombre AS validado_nombre,u.apellidos AS validado_apellidos,
           COUNT(a.id) AS adjuntos_count
    FROM requisitos r
    LEFT JOIN solicitud_requisitos sr ON sr.requisito_id=r.id AND sr.solicitud_id=?
    LEFT JOIN usuarios u ON sr.validado_por=u.id
    LEFT JOIN adjuntos_solicitud a ON a.solicitud_id=? AND a.requisito_id=r.id
    WHERE r.documento_servicio_id=? AND r.activo=1
    GROUP BY r.id
    ORDER BY r.orden`).all(req.params.id, req.params.id, solicitud.documento_servicio_id)
  const adjuntos = db.prepare('SELECT * FROM adjuntos_solicitud WHERE solicitud_id=? ORDER BY created_at DESC').all(req.params.id)
  const etapas = db.prepare('SELECT * FROM solicitud_etapas WHERE solicitud_id=? ORDER BY orden,id').all(req.params.id)
  const firmas = db.prepare(`SELECT f.*,fc.nombre AS firmante_nombre,fc.cargo AS firmante_cargo,fc.unidad AS firmante_unidad,u.nombre AS usuario_nombre,u.apellidos AS usuario_apellidos
    FROM firmas_solicitud f JOIN firmas_config fc ON f.firmante_id=fc.id LEFT JOIN usuarios u ON f.usuario_id=u.id WHERE f.solicitud_id=? ORDER BY f.created_at DESC`).all(req.params.id)
  const documentos_emitidos = db.prepare('SELECT * FROM documentos_emitidos WHERE solicitud_id=? AND activo=1 ORDER BY created_at DESC').all(req.params.id)
  const cursos_retiro = db.prepare('SELECT * FROM solicitud_cursos_retiro WHERE solicitud_id=? ORDER BY id').all(req.params.id)
  const sync_jobs = db.prepare('SELECT * FROM oracle_sync_jobs WHERE solicitud_id=? ORDER BY created_at DESC').all(req.params.id)

  ok(res, { solicitud, historial, comentarios, requisitos, adjuntos, etapas, firmas, documentos_emitidos, cursos_retiro, sync_jobs })
})

app.post('/api/solicitudes', requireAuth, (req, res) => {
  const { user, estudiante } = req.session
  const estudianteId = isStaff(user) ? parseInt(req.body.estudiante_id, 10) : estudiante?.id
  if (!estudianteId) return err(res, 'Selecciona un estudiante válido', 422)
  if (!req.body.documento_servicio_id) return err(res, 'Selecciona un documento o trámite', 422)

  const total = db.prepare('SELECT COUNT(*) AS c FROM solicitudes').get().c
  const codigo = `REQ-${new Date().getFullYear()}-${pad(total + 1)}`
  const doc = db.prepare('SELECT * FROM documentos_servicio WHERE id=?').get(req.body.documento_servicio_id)
  const dias = doc?.dias_habiles || 5
  const estadoPago = Number(doc?.costo || 0) > 0 ? (req.body.estado_pago || 'pendiente') : 'no_aplica'

  const datosJson = req.body.datos_json ? (typeof req.body.datos_json === 'string' ? req.body.datos_json : JSON.stringify(req.body.datos_json)) : (req.body.datos ? JSON.stringify(req.body.datos) : null)
  const tipoAcad = req.body.tipo_tramite_academico || req.body.tipo_retiro || null
  const id = db.prepare(`
    INSERT INTO solicitudes (codigo_solicitud,estudiante_id,documento_servicio_id,tipo_solicitud,estado,prioridad,campus,monto_pagado,estado_pago,metodo_pago,comprobante_pago,progreso,etapa_actual,fecha_estimada,lugar_recojo,comentario_general,datos_json,tipo_tramite_academico,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    codigo,
    estudianteId,
    req.body.documento_servicio_id,
    req.body.tipo_solicitud || 'en_linea',
    'enviada',
    req.body.prioridad || 'media',
    req.body.campus || 'Lima',
    req.body.monto_pagado || 0,
    estadoPago,
    req.body.metodo_pago || null,
    req.body.comprobante_pago || null,
    5,
    1,
    new Date(Date.now() + dias * 86400000).toISOString().split('T')[0],
    req.body.lugar_recojo || (req.body.tipo_solicitud === 'presencial' ? 'Oficina Central' : 'Virtual'),
    req.body.comentario_general || null,
    datosJson,
    tipoAcad,
    now(),
    now()
  ).lastInsertRowid

  db.prepare('INSERT INTO historial_solicitud (solicitud_id,usuario_id,etapa,responsable,estado_nuevo,observacion,fecha_accion,created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, user.id, 'Registrar trámite', 'Sistema', 'enviada', 'Solicitud registrada desde el portal', now(), now())
  createSolicitudWorkflow(id)
  const cursosRetiro = Array.isArray(req.body.cursos_retiro) ? req.body.cursos_retiro : []
  if (cursosRetiro.length) {
    const insCursoRet = db.prepare('INSERT INTO solicitud_cursos_retiro (solicitud_id,id_curso_alumno,id_carga_curso,id_curso_detalle,id_plan_curso,curso_nombre,curso_codigo,creditos,estado_anterior,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    cursosRetiro.forEach(c => insCursoRet.run(id, c.id_curso_alumno, c.id_carga_curso || null, c.id_curso_detalle || null, c.id_plan_curso || null, c.nombre || c.curso_nombre || '', c.codigo || c.curso_codigo || '', c.creditos || 0, c.estado || c.estado_anterior || '1', now(), now()))
  }
  audit(db, user.id, 'solicitudes', id, 'crear', `Solicitud ${codigo} creada`)

  const adjuntos = Array.isArray(req.body.adjuntos) ? req.body.adjuntos : []
  const insAdj = db.prepare('INSERT INTO adjuntos_solicitud (solicitud_id,requisito_id,nombre_archivo,ruta_archivo,tipo_archivo,tamano,progreso_upload,created_at) VALUES (?,?,?,?,?,?,?,?)')
  adjuntos.forEach(a => {
    if (!a || !a.nombre_archivo) return
    insAdj.run(id, a.requisito_id || null, a.nombre_archivo, a.ruta_archivo || `/uploads/${codigo}/${a.nombre_archivo}`, a.tipo_archivo || 'application/pdf', a.tamano || 0, 100, now())
  })

  res.status(201).json({ id, codigo, message: 'Solicitud creada exitosamente' })
})

app.put('/api/solicitudes/:id', requireAuth, (req, res) => {
  const fields = ['estado', 'prioridad', 'progreso', 'etapa_actual', 'comentario_general', 'estado_pago', 'metodo_pago', 'lugar_recojo']
  const allowed = Object.fromEntries(Object.entries(req.body).filter(([k]) => fields.includes(k)))
  if (Object.keys(allowed).length === 0) return err(res, 'No hay campos válidos para actualizar', 422)
  allowed.updated_at = now()
  const sets = Object.keys(allowed).map(k => `${k}=?`).join(',')
  const vals = [...Object.values(allowed), req.params.id]
  db.prepare(`UPDATE solicitudes SET ${sets} WHERE id=?`).run(...vals)
  ok(res, { message: 'Actualizada' })
})

app.put('/api/solicitudes/:id/estado', requireAuth, (req, res) => {
  const s = db.prepare('SELECT * FROM solicitudes WHERE id=?').get(req.params.id)
  if (!s) return err(res, 'No encontrada', 404)
  db.prepare('UPDATE solicitudes SET estado=?,progreso=?,updated_at=? WHERE id=?')
    .run(req.body.estado, req.body.progreso ?? s.progreso, now(), req.params.id)
  db.prepare('INSERT INTO historial_solicitud (solicitud_id,usuario_id,etapa,responsable,estado_anterior,estado_nuevo,observacion,fecha_accion,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(req.params.id, req.session.user.id, req.body.etapa || 'Cambio de estado', req.body.responsable || req.session.user.cargo || 'Administrador', s.estado, req.body.estado, req.body.observacion || null, now(), now())
  ok(res, { message: 'Estado actualizado' })
})

app.delete('/api/solicitudes/:id', requireAuth, (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  db.prepare('UPDATE solicitudes SET activo=0, estado=CASE WHEN estado=\'entregada\' THEN estado ELSE \'anulada\' END, updated_at=? WHERE id=?').run(now(), req.params.id)
  audit(db, req.session.user.id, 'solicitudes', req.params.id, 'desactivar', 'Solicitud desactivada sin borrar trazabilidad')
  ok(res, { message: 'Solicitud desactivada' })
})

// ADJUNTOS / STORAGE
app.post('/api/uploads', requireAuth, async (req, res) => {
  try {
    const solicitudId = parseInt(req.body.solicitud_id, 10)
    const requisitoId = req.body.requisito_id ? parseInt(req.body.requisito_id, 10) : null
    const nombre = safeName(req.body.nombre_archivo)
    const tipo = req.body.tipo_archivo || 'application/octet-stream'
    const data = req.body.data_base64
    const categoriaAdjunto = req.body.categoria_adjunto || (requisitoId ? 'requisito' : 'general')
    const comentarioId = req.body.comentario_id ? parseInt(req.body.comentario_id, 10) : null
    if (!solicitudId || !data) return err(res, 'solicitud_id y data_base64 son obligatorios', 422)
    const solicitud = getSolicitudBasic(solicitudId)
    if (!solicitud) return err(res, 'Solicitud no encontrada', 404)
    const { user, estudiante } = req.session
    if (!isStaff(user) && estudiante && solicitud.estudiante_id !== estudiante.id) return err(res, 'No autorizado', 403)
    const buffer = decodeBase64(data)
    if (!buffer.length) return err(res, 'Archivo vacío', 422)
    if (buffer.length > 15 * 1024 * 1024) return err(res, 'El archivo supera 15MB', 422)
    const key = `${solicitud.codigo_solicitud}/${Date.now()}-${nombre}`
    const stored = await storeAttachmentBuffer(buffer, key, tipo)
    const id = db.prepare(`INSERT INTO adjuntos_solicitud (solicitud_id,requisito_id,nombre_archivo,ruta_archivo,tipo_archivo,tamano,progreso_upload,storage_provider,bucket,object_key,checksum,estado_validacion,categoria_adjunto,comentario_id,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(solicitudId, requisitoId, nombre, `/api/adjuntos/${key}`, tipo, buffer.length, 100, stored.provider, stored.bucket, stored.objectKey, stored.checksum, 'pendiente', categoriaAdjunto, comentarioId, now()).lastInsertRowid
    if (requisitoId) {
      db.prepare(`INSERT INTO solicitud_requisitos (solicitud_id,requisito_id,estado,fuente,observacion,created_at,updated_at) VALUES (?,?,?,?,?,?,?)
        ON CONFLICT(solicitud_id,requisito_id) DO UPDATE SET estado='adjuntado',fuente='portal',observacion='Archivo adjuntado por el usuario',updated_at=excluded.updated_at`)
        .run(solicitudId, requisitoId, 'adjuntado', 'portal', 'Archivo adjuntado por el usuario', now(), now())
    }
    audit(db, user.id, 'adjuntos_solicitud', id, 'subir', `${nombre} (${stored.provider})`)
    ok(res, { id, nombre_archivo: nombre, storage_provider: stored.provider, object_key: stored.objectKey, checksum: stored.checksum })
  } catch (e) {
    console.error(e)
    err(res, 'No se pudo adjuntar el archivo', 500)
  }
})

app.get('/api/adjuntos/:id/download', requireAuth, async (req, res) => {
  const a = db.prepare('SELECT * FROM adjuntos_solicitud WHERE id=?').get(req.params.id)
  if (!a) return err(res, 'Adjunto no encontrado', 404)
  const s = getSolicitudBasic(a.solicitud_id)
  const { user, estudiante } = req.session
  if (!isStaff(user) && estudiante && s?.estudiante_id !== estudiante.id) return err(res, 'No autorizado', 403)
  return streamStoredFile(res, a, a.nombre_archivo)
})

app.post('/api/adjuntos/:id/token', requireAuth, (req, res) => {
  const a = db.prepare('SELECT * FROM adjuntos_solicitud WHERE id=?').get(req.params.id)
  if (!a) return err(res, 'Adjunto no encontrado', 404)
  const s = getSolicitudBasic(a.solicitud_id)
  const { user, estudiante } = req.session
  if (!isStaff(user) && estudiante && s?.estudiante_id !== estudiante.id) return err(res, 'No autorizado', 403)
  ok(res, createDownloadToken('adjunto', a.id, user.id, Number(req.body?.minutes || 20)))
})


app.get('/api/public/download/:token', async (req, res) => {
  const t = db.prepare('SELECT * FROM download_tokens WHERE token=? AND usado=0').get(req.params.token)
  if (!t) return err(res, 'Enlace inválido o utilizado', 404)
  if (new Date(t.expires_at).getTime() < Date.now()) return err(res, 'Enlace de descarga expirado', 410)
  db.prepare('UPDATE download_tokens SET usado=1 WHERE token=?').run(req.params.token)
  if (t.entidad_tipo === 'adjunto') {
    const a = db.prepare('SELECT * FROM adjuntos_solicitud WHERE id=?').get(t.entidad_id)
    if (!a) return err(res, 'Adjunto no encontrado', 404)
    return streamStoredFile(res, a, a.nombre_archivo)
  }
  if (t.entidad_tipo === 'catalogo_archivo') {
    const a = db.prepare('SELECT * FROM catalogo_archivos WHERE id=? AND activo=1').get(t.entidad_id)
    if (!a) return err(res, 'Archivo no encontrado', 404)
    return streamStoredFile(res, a, a.nombre_archivo)
  }
  if (t.entidad_tipo === 'plantilla') {
    const prepared = await ensurePlantillaPdf(t.entidad_id)
    if (!prepared) return err(res, 'Plantilla no encontrada', 404)
    const a = { ...prepared, nombre_archivo: prepared.archivo || `${prepared.nombre}.pdf` }
    return streamStoredFile(res, a, a.nombre_archivo)
  }
  if (t.entidad_tipo === 'documento_emitido') {
    const a = db.prepare('SELECT * FROM documentos_emitidos WHERE id=? AND activo=1').get(t.entidad_id)
    if (!a) return err(res, 'Documento no encontrado', 404)
    return streamStoredFile(res, a, a.nombre_archivo)
  }
  err(res, 'Tipo de enlace no soportado', 422)
})

// COMENTARIOS
app.post('/api/solicitudes/:id/comentarios', requireAuth, (req, res) => {
  const s = getSolicitudBasic(req.params.id)
  if (!s) return err(res, 'Solicitud no encontrada', 404)
  const contenido = String(req.body.contenido || '').trim()
  if (!contenido) return err(res, 'Comentario requerido', 422)
  const id = db.prepare('INSERT INTO comentarios_solicitud (solicitud_id,usuario_id,contenido,created_at) VALUES (?,?,?,?)').run(req.params.id, req.session.user.id, contenido, now()).lastInsertRowid
  audit(db, req.session.user.id, 'comentarios_solicitud', id, 'crear', `Comentario en solicitud ${req.params.id}`)
  res.status(201).json({ id, message: 'Comentario registrado' })
})

// REQUISITOS
app.post('/api/solicitudes/:id/requisitos/auto-validar', requireAuth, (req, res) => {
  if (!requireCapability(req, res, 'requisitos')) return
  const s = getSolicitudBasic(req.params.id)
  if (!s) return err(res, 'Solicitud no encontrada', 404)
  const reqs = db.prepare('SELECT * FROM requisitos WHERE documento_servicio_id=? AND tipo=\'automatico\' AND activo=1').all(s.documento_servicio_id)
  const stmt = db.prepare(`INSERT INTO solicitud_requisitos (solicitud_id,requisito_id,estado,fuente,validado_por,validado_at,observacion,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(solicitud_id,requisito_id) DO UPDATE SET estado='aprobado',fuente='sistema_academico',validado_por=excluded.validado_por,validado_at=excluded.validado_at,observacion=excluded.observacion,updated_at=excluded.updated_at`)
  reqs.forEach(r => stmt.run(req.params.id, r.id, 'aprobado', 'sistema_academico', req.session.user.id, now(), 'Validación automática ejecutada desde backend sin alterar tablas externas', now(), now()))
  audit(db, req.session.user.id, 'solicitud_requisitos', req.params.id, 'auto_validar', `${reqs.length} requisitos automáticos`)
  ok(res, { message: 'Requisitos automáticos validados', total: reqs.length })
})

app.post('/api/solicitudes/:id/requisitos/:requisitoId/validar', requireAuth, (req, res) => {
  if (!requireCapability(req, res, 'requisitos')) return
  const solicitudId = parseInt(req.params.id, 10)
  const requisitoId = parseInt(req.params.requisitoId, 10)
  const estado = req.body.estado || 'aprobado'
  if (!['aprobado','observado','rechazado','pendiente','adjuntado'].includes(estado)) return err(res, 'Estado de requisito inválido', 422)
  const adjuntos = db.prepare('SELECT COUNT(*) AS c FROM adjuntos_solicitud WHERE solicitud_id=? AND requisito_id=?').get(solicitudId, requisitoId).c
  const reqData = db.prepare('SELECT * FROM requisitos WHERE id=?').get(requisitoId)
  if (estado === 'aprobado' && reqData?.tipo !== 'automatico' && Number(reqData?.obligatorio) === 1 && adjuntos === 0) {
    return err(res, 'No se puede aprobar un requisito obligatorio sin adjunto', 422)
  }
  db.prepare(`INSERT INTO solicitud_requisitos (solicitud_id,requisito_id,estado,fuente,validado_por,validado_at,observacion,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(solicitud_id,requisito_id) DO UPDATE SET estado=excluded.estado,fuente=excluded.fuente,validado_por=excluded.validado_por,validado_at=excluded.validado_at,observacion=excluded.observacion,updated_at=excluded.updated_at`)
    .run(solicitudId, requisitoId, estado, 'usuario_admin', req.session.user.id, now(), req.body.observacion || null, now(), now())
  audit(db, req.session.user.id, 'solicitud_requisitos', requisitoId, 'validar', `${estado}: solicitud ${solicitudId}`)
  ok(res, { message: 'Requisito actualizado' })
})

// ETAPAS / CONSEJO / VB / FIRMAS
app.post('/api/solicitudes/:id/etapas/:etapaId/accion', requireAuth, async (req, res) => {
  const solicitudId = parseInt(req.params.id, 10)
  const etapaId = parseInt(req.params.etapaId, 10)
  const etapa = db.prepare('SELECT * FROM solicitud_etapas WHERE id=? AND solicitud_id=?').get(etapaId, solicitudId)
  if (!etapa) return err(res, 'Etapa no encontrada', 404)
  const accion = req.body.accion || 'aprobar'
  if (!canOperateEtapa(req.session.user, etapa, accion)) return err(res, 'Tu rol no puede operar esta etapa', 403)
  if (etapa.tipo === 'validacion' && accion === 'aprobar') {
    const missing = validateRequiredRequirements(solicitudId)
    if (missing.length) return err(res, `Faltan requisitos obligatorios por validar: ${missing.map(m=>m.nombre).join(', ')}`, 422)
  }
  let estado = accion === 'rechazar' ? 'rechazada' : accion === 'observar' ? 'observada' : 'aprobada'
  db.prepare('UPDATE solicitud_etapas SET estado=?,acta_numero=?,acuerdo=?,aprobado_por=?,aprobado_at=?,observacion=?,updated_at=? WHERE id=?')
    .run(estado, req.body.acta_numero || etapa.acta_numero || null, req.body.acuerdo || etapa.acuerdo || null, req.session.user.id, now(), req.body.observacion || null, now(), etapaId)
  db.prepare('INSERT INTO historial_solicitud (solicitud_id,usuario_id,etapa,responsable,estado_anterior,estado_nuevo,observacion,fecha_accion,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(solicitudId, req.session.user.id, etapa.nombre, etapa.responsable || req.session.user.cargo || 'Área responsable', etapa.estado, estado, req.body.observacion || req.body.acuerdo || null, now(), now())
  if (etapa.requiere_firma && req.body.firmante_id) {
    applyFirma({ solicitudId, etapaId, firmanteId: req.body.firmante_id, usuarioId: req.session.user.id, tipo: etapa.tipo === 'vb' ? 'vb' : 'firma', modo: 'manual', observacion: req.body.observacion })
  }
  audit(db, req.session.user.id, 'solicitud_etapas', etapaId, accion, `${etapa.nombre} -> ${estado}`)
  recalcSolicitudProgress(solicitudId)
  const activeAfter = db.prepare(`SELECT COUNT(*) AS c FROM solicitud_etapas WHERE solicitud_id=? AND estado NOT IN ('aprobada','omitida','firmada')`).get(solicitudId).c
  let sync = null
  if (activeAfter === 0 || etapa.tipo === 'procesamiento_retiro' || etapa.tipo === 'sync_academico') sync = await processRetiroAcademico(solicitudId, req.session.user.id)
  ok(res, { message: 'Etapa actualizada', sync })
})

app.post('/api/solicitudes/:id/avanzar', requireAuth, async (req, res) => {
  const solicitudId = parseInt(req.params.id, 10)
  const etapa = db.prepare(`SELECT * FROM solicitud_etapas WHERE solicitud_id=? AND estado IN ('pendiente','en_proceso','observada') ORDER BY orden,id LIMIT 1`).get(solicitudId)
  if (!etapa) return err(res, 'No hay etapas pendientes', 422)
  if (!canOperateEtapa(req.session.user, etapa, 'aprobar')) return err(res, 'Tu rol no puede avanzar esta etapa', 403)
  if (etapa.tipo === 'validacion') {
    const missing = validateRequiredRequirements(solicitudId)
    if (missing.length) return err(res, `Faltan requisitos obligatorios por validar: ${missing.map(m=>m.nombre).join(', ')}`, 422)
  }
  db.prepare('UPDATE solicitud_etapas SET estado=?,acta_numero=?,acuerdo=?,aprobado_por=?,aprobado_at=?,observacion=?,updated_at=? WHERE id=?')
    .run('aprobada', req.body.acta_numero || null, req.body.acuerdo || null, req.session.user.id, now(), req.body.observacion || null, now(), etapa.id)
  db.prepare('INSERT INTO historial_solicitud (solicitud_id,usuario_id,etapa,responsable,estado_anterior,estado_nuevo,observacion,fecha_accion,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(solicitudId, req.session.user.id, etapa.nombre, etapa.responsable || req.session.user.cargo || 'Área responsable', etapa.estado, 'aprobada', req.body.observacion || req.body.acuerdo || null, now(), now())
  audit(db, req.session.user.id, 'solicitud_etapas', etapa.id, 'avanzar', `${etapa.nombre} aprobada`)
  recalcSolicitudProgress(solicitudId)
  const activeAfter = db.prepare(`SELECT COUNT(*) AS c FROM solicitud_etapas WHERE solicitud_id=? AND estado NOT IN ('aprobada','omitida','firmada')`).get(solicitudId).c
  let sync = null
  if (activeAfter === 0 || etapa.tipo === 'procesamiento_retiro' || etapa.tipo === 'sync_academico') sync = await processRetiroAcademico(solicitudId, req.session.user.id)
  ok(res, { message: 'Solicitud avanzada', etapa, sync })
})

app.get('/api/firmas/config', requireAuth, (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  ok(res, db.prepare('SELECT * FROM firmas_config ORDER BY orden,id').all())
})
app.post('/api/firmas/config', requireAuth, async (req, res) => {
  if (!requireCapability(req, res, 'firmas_config')) return
  try {
    const id = db.prepare('INSERT INTO firmas_config (nombre,cargo,unidad,tipo,modo,orden,activo,sello_texto,plantilla_demo,demo_firma,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(req.body.nombre, req.body.cargo, req.body.unidad || null, req.body.tipo || 'firma', req.body.modo || 'manual', req.body.orden || 1, normalizeBool(req.body.activo ?? 1), req.body.sello_texto || null, req.body.plantilla_demo || null, normalizeBool(req.body.demo_firma ?? 1), now(), now()).lastInsertRowid
    const firma = await storeOptionalFirmImage('firma', id, req.body, 'firma', {})
    const sello = await storeOptionalFirmImage('sello', id, req.body, 'sello', {})
    db.prepare(`UPDATE firmas_config SET
      firma_imagen_nombre=?,firma_imagen_tipo=?,firma_imagen_storage_provider=?,firma_imagen_bucket=?,firma_imagen_object_key=?,firma_imagen_checksum=?,
      sello_imagen_nombre=?,sello_imagen_tipo=?,sello_imagen_storage_provider=?,sello_imagen_bucket=?,sello_imagen_object_key=?,sello_imagen_checksum=?,updated_at=? WHERE id=?`)
      .run(firma.nombre, firma.tipo, firma.provider, firma.bucket, firma.objectKey, firma.checksum, sello.nombre, sello.tipo, sello.provider, sello.bucket, sello.objectKey, sello.checksum, now(), id)
    audit(db, req.session.user.id, 'firmas_config', id, 'crear', `${req.body.nombre}${firma.objectKey ? ' con firma visual' : ''}${sello.objectKey ? ' y sello visual' : ''}`)
    res.status(201).json({ id })
  } catch(e) { console.error(e); err(res, e.message || 'No se pudo crear firmante', 422) }
})
app.put('/api/firmas/config/:id', requireAuth, async (req, res) => {
  if (!requireCapability(req, res, 'firmas_config')) return
  const prev = db.prepare('SELECT * FROM firmas_config WHERE id=?').get(req.params.id)
  if (!prev) return err(res, 'Firmante no encontrado', 404)
  try {
    const firma = await storeOptionalFirmImage('firma', req.params.id, req.body, 'firma', prev)
    const sello = await storeOptionalFirmImage('sello', req.params.id, req.body, 'sello', prev)
    db.prepare(`UPDATE firmas_config SET nombre=?,cargo=?,unidad=?,tipo=?,modo=?,orden=?,activo=?,sello_texto=?,plantilla_demo=?,demo_firma=?,
      firma_imagen_nombre=?,firma_imagen_tipo=?,firma_imagen_storage_provider=?,firma_imagen_bucket=?,firma_imagen_object_key=?,firma_imagen_checksum=?,
      sello_imagen_nombre=?,sello_imagen_tipo=?,sello_imagen_storage_provider=?,sello_imagen_bucket=?,sello_imagen_object_key=?,sello_imagen_checksum=?,updated_at=? WHERE id=?`)
      .run(req.body.nombre, req.body.cargo, req.body.unidad || null, req.body.tipo || 'firma', req.body.modo || 'manual', req.body.orden || 1, normalizeBool(req.body.activo ?? 1), req.body.sello_texto || null, req.body.plantilla_demo || null, normalizeBool(req.body.demo_firma ?? 1),
        firma.nombre, firma.tipo, firma.provider, firma.bucket, firma.objectKey, firma.checksum, sello.nombre, sello.tipo, sello.provider, sello.bucket, sello.objectKey, sello.checksum, now(), req.params.id)
    audit(db, req.session.user.id, 'firmas_config', req.params.id, 'actualizar', `${req.body.nombre}${firma.objectKey ? ' con firma visual' : ''}${sello.objectKey ? ' y sello visual' : ''}`)
    ok(res, { message: 'Configuración actualizada' })
  } catch(e) { console.error(e); err(res, e.message || 'No se pudo actualizar firmante', 422) }
})
app.delete('/api/firmas/config/:id', requireAuth, (req, res) => {
  if (!requireCapability(req, res, 'firmas_config')) return
  db.prepare('UPDATE firmas_config SET activo=0,updated_at=? WHERE id=?').run(now(), req.params.id)
  ok(res, { message: 'Firmante desactivado' })
})

app.get('/api/firmas/config/:id/:kind-imagen', requireAuth, async (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  const kind = req.params.kind === 'sello' ? 'sello' : 'firma'
  const f = db.prepare('SELECT * FROM firmas_config WHERE id=?').get(req.params.id)
  if (!f) return err(res, 'Firmante no encontrado', 404)
  const row = {
    storage_provider: f[`${kind}_imagen_storage_provider`],
    bucket: f[`${kind}_imagen_bucket`],
    object_key: f[`${kind}_imagen_object_key`],
    tipo_archivo: f[`${kind}_imagen_tipo`] || 'image/jpeg',
    nombre_archivo: f[`${kind}_imagen_nombre`] || `${kind}.jpg`,
  }
  if (!row.object_key) return err(res, 'Imagen no configurada', 404)
  return streamStoredFile(res, row, row.nombre_archivo)
})

app.post('/api/solicitudes/:id/firmas/aplicar', requireAuth, (req, res) => {
  if (!hasCapability(req.session.user, 'vb') && !hasCapability(req.session.user, 'firma_final')) return err(res, 'No autorizado para firmar/VB', 403)
  try {
    const out = applyFirma({ solicitudId: parseInt(req.params.id,10), etapaId: req.body.etapa_id || null, firmanteId: req.body.firmante_id, usuarioId: req.session.user.id, tipo: req.body.tipo || 'firma', modo: req.body.modo || 'manual', observacion: req.body.observacion })
    audit(db, req.session.user.id, 'firmas_solicitud', req.params.id, 'firmar', out.codigo_verificacion)
    recalcSolicitudProgress(req.params.id)
    ok(res, { message: 'Firma/VB aplicado', ...out })
  } catch(e) { err(res, e.message, 422) }
})


// DOCUMENTOS EMITIDOS
app.get('/api/solicitudes/:id/documentos-emitidos', requireAuth, (req, res) => {
  const solicitud = getSolicitudBasic(req.params.id)
  if (!solicitud) return err(res, 'Solicitud no encontrada', 404)
  const { user, estudiante } = req.session
  if (!isStaff(user) && estudiante && solicitud.estudiante_id !== estudiante.id) return err(res, 'No autorizado', 403)
  const rows = db.prepare('SELECT * FROM documentos_emitidos WHERE solicitud_id=? AND activo=1 ORDER BY created_at DESC').all(req.params.id)
  ok(res, { data: rows })
})

app.post('/api/solicitudes/:id/documento-final/generar', requireAuth, async (req, res) => {
  if (!requireCapability(req, res, 'emision')) return
  try {
    const payload = await generateDocumentoPdf(parseInt(req.params.id,10), req.body.plantilla_id || null)
    const buffer = payload.buffer
    const stored = await storeAttachmentBuffer(buffer, `emitidos/${req.params.id}/${Date.now()}-${payload.nombre}`, 'application/pdf')
    const docId = db.prepare(`INSERT INTO documentos_emitidos (solicitud_id,plantilla_id,nombre_archivo,formato,tipo_archivo,tamano,storage_provider,bucket,object_key,checksum,codigo_verificacion,generado_por,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(req.params.id, payload.plantilla?.id || req.body.plantilla_id || null, payload.nombre, 'PDF', 'application/pdf', buffer.length, stored.provider, stored.bucket, stored.objectKey, stored.checksum, payload.codigo, req.session.user.id, now(), now()).lastInsertRowid
    db.prepare("UPDATE solicitudes SET estado=?,progreso=?,updated_at=? WHERE id=? AND estado IN ('aprobada','en_revision','en_proceso','emitida')").run('emitida', 100, now(), req.params.id)
    db.prepare('INSERT INTO historial_solicitud (solicitud_id,usuario_id,etapa,responsable,estado_nuevo,observacion,fecha_accion,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(req.params.id, req.session.user.id, 'Emisión de documento', 'Secretaría General', 'emitida', `Documento final generado: ${payload.codigo}`, now(), now())
    audit(db, req.session.user.id, 'documentos_emitidos', docId, 'generar', payload.codigo)
    ok(res, { message: 'Documento final generado', id: docId, codigo_verificacion: payload.codigo })
  } catch(e) { console.error(e); err(res, e.message || 'No se pudo generar el documento final', 500) }
})

app.get('/api/documentos-emitidos/:id/download', requireAuth, async (req, res) => {
  const d = db.prepare('SELECT * FROM documentos_emitidos WHERE id=? AND activo=1').get(req.params.id)
  if (!d) return err(res, 'Documento emitido no encontrado', 404)
  const solicitud = getSolicitudBasic(d.solicitud_id)
  const { user, estudiante } = req.session
  if (!isStaff(user) && estudiante && solicitud?.estudiante_id !== estudiante.id) return err(res, 'No autorizado', 403)
  return streamStoredFile(res, d, d.nombre_archivo)
})

app.post('/api/documentos-emitidos/:id/token', requireAuth, (req, res) => {
  const d = db.prepare('SELECT * FROM documentos_emitidos WHERE id=? AND activo=1').get(req.params.id)
  if (!d) return err(res, 'Documento emitido no encontrado', 404)
  const solicitud = getSolicitudBasic(d.solicitud_id)
  const { user, estudiante } = req.session
  if (!isStaff(user) && estudiante && solicitud?.estudiante_id !== estudiante.id) return err(res, 'No autorizado', 403)
  ok(res, createDownloadToken('documento_emitido', d.id, user.id, Number(req.body?.minutes || 20)))
})

app.get('/api/validar-documento/:codigo', (req, res) => {
  const d = db.prepare(`SELECT de.codigo_verificacion,de.nombre_archivo,de.created_at,s.codigo_solicitud,dsv.nombre AS documento,u.nombre,u.apellidos
    FROM documentos_emitidos de JOIN solicitudes s ON de.solicitud_id=s.id JOIN documentos_servicio dsv ON s.documento_servicio_id=dsv.id JOIN estudiantes e ON s.estudiante_id=e.id JOIN usuarios u ON e.usuario_id=u.id WHERE de.codigo_verificacion=? AND de.activo=1`).get(req.params.codigo)
  if (!d) return err(res, 'Código de verificación no encontrado', 404)
  ok(res, { valido: true, data: d })
})

// AUDITORIA / CONFIG
app.get('/api/auditoria', requireAuth, (req, res) => {
  if (!hasCapability(req.session.user, 'auditoria') && !hasCapability(req.session.user, 'reportes')) return err(res, 'No autorizado', 403)
  const rows = auditoriaReporteRows(req).slice(0, 200).map((r, idx) => ({ id: idx + 1, ...r }))
  ok(res, { data: rows })
})
app.get('/api/sistema/config', requireAuth, (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  ok(res, { firmas: db.prepare('SELECT * FROM firmas_config ORDER BY orden,id').all(), config: db.prepare('SELECT * FROM sistema_config ORDER BY clave').all() })
})

// CATEGORIAS
app.get('/api/categorias', requireAuth, (_, res) => {
  const cats = db.prepare('SELECT * FROM categorias ORDER BY orden, nombre').all()
  cats.forEach(cat => {
    cat.archivos = db.prepare("SELECT id,entidad_tipo,entidad_id,nombre_archivo,descripcion,tipo_archivo,tamano,storage_provider,checksum,created_at FROM catalogo_archivos WHERE entidad_tipo='categoria' AND entidad_id=? AND activo=1 ORDER BY created_at DESC").all(cat.id)
    cat.documentos = db.prepare('SELECT * FROM documentos_servicio WHERE categoria_id=? ORDER BY codigo').all(cat.id)
    cat.documentos.forEach(doc => {
      doc.archivos = db.prepare("SELECT id,entidad_tipo,entidad_id,nombre_archivo,descripcion,tipo_archivo,tamano,storage_provider,checksum,created_at FROM catalogo_archivos WHERE entidad_tipo='documento' AND entidad_id=? AND activo=1 ORDER BY created_at DESC").all(doc.id)
      doc.requisitos = db.prepare('SELECT * FROM requisitos WHERE documento_servicio_id=? ORDER BY orden').all(doc.id)
      doc.requisitos.forEach(rq => {
        rq.archivos = db.prepare("SELECT id,entidad_tipo,entidad_id,nombre_archivo,descripcion,tipo_archivo,tamano,storage_provider,checksum,created_at FROM catalogo_archivos WHERE entidad_tipo='requisito' AND entidad_id=? AND activo=1 ORDER BY created_at DESC").all(rq.id)
      })
      const rutas = db.prepare('SELECT * FROM rutas_aprobacion WHERE documento_servicio_id=? ORDER BY id').all(doc.id)
      rutas.forEach(r => {
        r.etapas = db.prepare('SELECT * FROM etapas_ruta WHERE ruta_aprobacion_id=? ORDER BY orden,id').all(r.id)
        r.archivos = db.prepare("SELECT id,entidad_tipo,entidad_id,nombre_archivo,descripcion,tipo_archivo,tamano,storage_provider,checksum,created_at FROM catalogo_archivos WHERE entidad_tipo='ruta' AND entidad_id=? AND activo=1 ORDER BY created_at DESC").all(r.id)
      })
      doc.rutas = rutas
    })
  })
  ok(res, cats)
})

app.post('/api/categorias', requireAuth, (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  const id = db.prepare('INSERT INTO categorias (nombre,descripcion,icono,activo,orden) VALUES (?,?,?,?,?)')
    .run(req.body.nombre, req.body.descripcion || null, req.body.icono || 'folder', normalizeBool(req.body.activo ?? 1), req.body.orden || 0).lastInsertRowid
  res.status(201).json({ id, message: 'Creada' })
})

app.put('/api/categorias/:id', requireAuth, (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  const c = db.prepare('SELECT * FROM categorias WHERE id=?').get(req.params.id)
  if (!c) return err(res, 'Categoría no encontrada', 404)
  db.prepare('UPDATE categorias SET nombre=?,descripcion=?,icono=?,activo=?,orden=? WHERE id=?')
    .run(req.body.nombre || c.nombre, req.body.descripcion ?? c.descripcion, req.body.icono || c.icono || 'folder', normalizeBool(req.body.activo ?? c.activo), req.body.orden ?? c.orden, req.params.id)
  audit(db, req.session.user.id, 'categorias', req.params.id, 'actualizar', 'Categoría actualizada desde catálogo')
  ok(res, { message: 'Actualizada' })
})

app.delete('/api/categorias/:id', requireAuth, (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  db.prepare('UPDATE categorias SET activo=0 WHERE id=?').run(req.params.id)
  audit(db, req.session.user.id, 'categorias', req.params.id, 'desactivar', 'Categoría desactivada')
  ok(res, { message: 'Categoría desactivada' })
})

// DOCUMENTOS
app.get('/api/documentos', requireAuth, (req, res) => {
  let sql = 'SELECT d.*,c.nombre AS categoria FROM documentos_servicio d JOIN categorias c ON d.categoria_id=c.id WHERE 1=1'
  const p = []
  if (req.query.categoria_id) { sql += ' AND d.categoria_id=?'; p.push(req.query.categoria_id) }
  if (req.query.buscar) { sql += ' AND d.nombre LIKE ?'; p.push(`%${req.query.buscar}%`) }
  ok(res, db.prepare(sql + ' ORDER BY c.orden,d.codigo').all(...p))
})

app.post('/api/documentos', requireAuth, (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  const total = db.prepare('SELECT COUNT(*) AS c FROM documentos_servicio').get().c
  const codigo = req.body.codigo || `OE-${pad(total + 1)}`
  const id = db.prepare('INSERT INTO documentos_servicio (categoria_id,nombre,codigo,descripcion,costo,responsable,dias_habiles,activo) VALUES (?,?,?,?,?,?,?,?)')
    .run(req.body.categoria_id, req.body.nombre, codigo, req.body.descripcion, req.body.costo || 0, req.body.responsable, req.body.dias_habiles || 5, normalizeBool(req.body.activo ?? 1)).lastInsertRowid
  audit(db, req.session.user.id, 'documentos_servicio', id, 'crear', `Documento ${codigo} creado`)
  res.status(201).json({ id, message: 'Creado' })
})

app.put('/api/documentos/:id', requireAuth, (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  const d = db.prepare('SELECT * FROM documentos_servicio WHERE id=?').get(req.params.id)
  if (!d) return err(res, 'Documento no encontrado', 404)
  db.prepare('UPDATE documentos_servicio SET categoria_id=?,codigo=?,nombre=?,descripcion=?,costo=?,responsable=?,dias_habiles=?,activo=? WHERE id=?')
    .run(req.body.categoria_id || d.categoria_id, req.body.codigo || d.codigo, req.body.nombre || d.nombre, req.body.descripcion ?? d.descripcion, req.body.costo ?? d.costo, req.body.responsable ?? d.responsable, req.body.dias_habiles ?? d.dias_habiles, normalizeBool(req.body.activo ?? d.activo), req.params.id)
  audit(db, req.session.user.id, 'documentos_servicio', req.params.id, 'actualizar', 'Documento actualizado desde catálogo')
  ok(res, { message: 'Actualizado' })
})

app.delete('/api/documentos/:id', requireAuth, (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  db.prepare('UPDATE documentos_servicio SET activo=0 WHERE id=?').run(req.params.id)
  audit(db, req.session.user.id, 'documentos_servicio', req.params.id, 'desactivar', 'Documento desactivado desde catálogo')
  ok(res, { message: 'Documento desactivado' })
})

function refreshRutaTotals(rutaId) {
  const total = db.prepare('SELECT COUNT(*) AS c FROM etapas_ruta WHERE ruta_aprobacion_id=?').get(rutaId).c
  const approvals = db.prepare('SELECT COUNT(*) AS c FROM etapas_ruta WHERE ruta_aprobacion_id=? AND requiere_aprobacion=1').get(rutaId).c
  db.prepare('UPDATE rutas_aprobacion SET total_etapas=?, aprobaciones_requeridas=? WHERE id=?').run(total, approvals, rutaId)
}

function cloneRutaIfLinked(rutaId, usuarioId, motivo='versionar') {
  const ruta = db.prepare('SELECT * FROM rutas_aprobacion WHERE id=?').get(rutaId)
  if (!ruta) throw new Error('Ruta no encontrada')
  const linked = db.prepare('SELECT COUNT(*) AS c FROM solicitud_etapas WHERE ruta_aprobacion_id=?').get(rutaId).c
  if (linked === 0) return { id: rutaId, cloned:false, original:ruta }
  const version = Number(ruta.version || 1) + 1
  const newId = db.prepare(`INSERT INTO rutas_aprobacion (documento_servicio_id,nombre,descripcion,total_etapas,aprobaciones_requeridas,tiempo_respuesta_dias,activo,version,parent_route_id) VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(ruta.documento_servicio_id, ruta.nombre, ruta.descripcion, ruta.total_etapas, ruta.aprobaciones_requeridas, ruta.tiempo_respuesta_dias, 1, version, ruta.parent_route_id || ruta.id).lastInsertRowid
  const etapas = db.prepare('SELECT * FROM etapas_ruta WHERE ruta_aprobacion_id=? ORDER BY orden,id').all(rutaId)
  const ins = db.prepare('INSERT INTO etapas_ruta (ruta_aprobacion_id,orden,nombre,responsable,requiere_aprobacion,tipo,requiere_firma) VALUES (?,?,?,?,?,?,?)')
  etapas.forEach(e => ins.run(newId, e.orden, e.nombre, e.responsable, e.requiere_aprobacion, e.tipo || 'revision', e.requiere_firma || 0))
  db.prepare('UPDATE rutas_aprobacion SET activo=0,replaced_by_id=? WHERE id=?').run(newId, rutaId)
  audit(db, usuarioId, 'rutas_aprobacion', newId, motivo, `Nueva version creada desde ruta ${rutaId}`)
  return { id:newId, cloned:true, original:ruta }
}

// REQUISITOS DE SERVICIO
app.post('/api/requisitos', requireAuth, (req, res) => {
  if (!staffOnly(req, res)) return
  const documentoId = parseInt(req.body.documento_servicio_id, 10)
  const nombre = String(req.body.nombre || '').trim()
  if (!documentoId || !nombre) return err(res, 'documento_servicio_id y nombre son obligatorios', 422)
  const doc = db.prepare('SELECT id FROM documentos_servicio WHERE id=?').get(documentoId)
  if (!doc) return err(res, 'Documento no encontrado', 404)
  const orden = req.body.orden ?? (db.prepare('SELECT COALESCE(MAX(orden),0)+1 AS n FROM requisitos WHERE documento_servicio_id=?').get(documentoId).n)
  const id = db.prepare('INSERT INTO requisitos (documento_servicio_id,nombre,descripcion,obligatorio,tipo,activo,orden) VALUES (?,?,?,?,?,?,?)')
    .run(documentoId, nombre, req.body.descripcion || null, normalizeBool(req.body.obligatorio ?? 1), req.body.tipo || 'manual', normalizeBool(req.body.activo ?? 1), orden).lastInsertRowid
  audit(db, req.session.user.id, 'requisitos', id, 'crear', `Requisito creado para documento ${documentoId}`)
  res.status(201).json({ id, message: 'Requisito creado' })
})

app.put('/api/requisitos/:id', requireAuth, (req, res) => {
  if (!staffOnly(req, res)) return
  const r = db.prepare('SELECT * FROM requisitos WHERE id=?').get(req.params.id)
  if (!r) return err(res, 'Requisito no encontrado', 404)
  db.prepare('UPDATE requisitos SET nombre=?,descripcion=?,obligatorio=?,tipo=?,activo=?,orden=? WHERE id=?')
    .run(req.body.nombre || r.nombre, req.body.descripcion ?? r.descripcion, normalizeBool(req.body.obligatorio ?? r.obligatorio), req.body.tipo || r.tipo, normalizeBool(req.body.activo ?? r.activo), req.body.orden ?? r.orden, req.params.id)
  audit(db, req.session.user.id, 'requisitos', req.params.id, 'actualizar', 'Requisito actualizado desde catálogo')
  ok(res, { message: 'Requisito actualizado' })
})

app.delete('/api/requisitos/:id', requireAuth, (req, res) => {
  if (!staffOnly(req, res)) return
  const inUse = db.prepare('SELECT COUNT(*) AS c FROM solicitud_requisitos WHERE requisito_id=?').get(req.params.id).c
  if (inUse > 0) {
    db.prepare('UPDATE requisitos SET activo=0 WHERE id=?').run(req.params.id)
    audit(db, req.session.user.id, 'requisitos', req.params.id, 'desactivar', 'Requisito desactivado por tener solicitudes vinculadas')
    return ok(res, { message: 'Requisito desactivado porque ya tiene solicitudes asociadas' })
  }
  db.prepare('DELETE FROM requisitos WHERE id=?').run(req.params.id)
  audit(db, req.session.user.id, 'requisitos', req.params.id, 'eliminar', 'Requisito eliminado')
  ok(res, { message: 'Requisito eliminado' })
})

// RUTAS Y ETAPAS
app.post('/api/rutas', requireAuth, (req, res) => {
  if (!staffOnly(req, res)) return
  const documentoId = parseInt(req.body.documento_servicio_id, 10)
  const nombre = String(req.body.nombre || '').trim()
  if (!documentoId || !nombre) return err(res, 'documento_servicio_id y nombre son obligatorios', 422)
  const id = db.prepare('INSERT INTO rutas_aprobacion (documento_servicio_id,nombre,descripcion,total_etapas,aprobaciones_requeridas,tiempo_respuesta_dias,activo) VALUES (?,?,?,?,?,?,?)')
    .run(documentoId, nombre, req.body.descripcion || null, 0, 0, req.body.tiempo_respuesta_dias || 5, normalizeBool(req.body.activo ?? 1)).lastInsertRowid
  const etapas = Array.isArray(req.body.etapas) ? req.body.etapas : []
  const ins = db.prepare('INSERT INTO etapas_ruta (ruta_aprobacion_id,orden,nombre,responsable,requiere_aprobacion,tipo,requiere_firma) VALUES (?,?,?,?,?,?,?)')
  etapas.forEach((e, idx) => ins.run(id, e.orden ?? idx + 1, e.nombre || `Etapa ${idx + 1}`, e.responsable || 'Área responsable', normalizeBool(e.requiere_aprobacion ?? 1), e.tipo || 'revision', normalizeBool(e.requiere_firma ?? 0)))
  if (!etapas.length) {
    ins.run(id, 1, 'Recepción', 'Mesa de partes', 0, 'recepcion', 0)
    ins.run(id, 2, 'Validación de requisitos', 'Área responsable', 1, 'validacion', 0)
    ins.run(id, 3, 'VB Secretaría General', 'Secretaría General', 1, 'vb', 1)
    ins.run(id, 4, 'Entrega', 'Portal virtual', 0, 'entrega', 0)
  }
  refreshRutaTotals(id)
  audit(db, req.session.user.id, 'rutas_aprobacion', id, 'crear', `Ruta creada para documento ${documentoId}`)
  res.status(201).json({ id, message: 'Ruta creada' })
})

app.put('/api/rutas/:id', requireAuth, (req, res) => {
  if (!staffOnly(req, res)) return
  try {
    const target = cloneRutaIfLinked(req.params.id, req.session.user.id, 'versionar_actualizar')
    const ruta = db.prepare('SELECT * FROM rutas_aprobacion WHERE id=?').get(target.id)
    if (!ruta) return err(res, 'Ruta no encontrada', 404)
    db.prepare('UPDATE rutas_aprobacion SET nombre=?,descripcion=?,tiempo_respuesta_dias=?,activo=? WHERE id=?')
      .run(req.body.nombre || ruta.nombre, req.body.descripcion ?? ruta.descripcion, req.body.tiempo_respuesta_dias ?? ruta.tiempo_respuesta_dias, normalizeBool(req.body.activo ?? ruta.activo), target.id)
    audit(db, req.session.user.id, 'rutas_aprobacion', target.id, 'actualizar', target.cloned ? 'Ruta versionada y actualizada; solicitudes existentes conservan su snapshot' : 'Ruta actualizada desde catálogo')
    ok(res, { id: target.id, versionada: target.cloned, message: target.cloned ? 'Ruta versionada y actualizada; las solicitudes existentes conservaron su flujo anterior' : 'Ruta actualizada' })
  } catch(e) { err(res, e.message || 'No se pudo actualizar la ruta', 500) }
})

app.delete('/api/rutas/:id', requireAuth, (req, res) => {
  if (!staffOnly(req, res)) return
  const linked = db.prepare('SELECT COUNT(*) AS c FROM solicitud_etapas WHERE ruta_aprobacion_id=?').get(req.params.id).c
  if (linked > 0) {
    db.prepare('UPDATE rutas_aprobacion SET activo=0 WHERE id=?').run(req.params.id)
    audit(db, req.session.user.id, 'rutas_aprobacion', req.params.id, 'desactivar', 'Ruta desactivada por solicitudes vinculadas')
    return ok(res, { message: 'Ruta desactivada porque ya tiene solicitudes asociadas' })
  }
  db.prepare('DELETE FROM etapas_ruta WHERE ruta_aprobacion_id=?').run(req.params.id)
  db.prepare('DELETE FROM rutas_aprobacion WHERE id=?').run(req.params.id)
  audit(db, req.session.user.id, 'rutas_aprobacion', req.params.id, 'eliminar', 'Ruta eliminada')
  ok(res, { message: 'Ruta eliminada' })
})

app.post('/api/rutas/:id/etapas', requireAuth, (req, res) => {
  if (!staffOnly(req, res)) return
  const target = cloneRutaIfLinked(req.params.id, req.session.user.id, 'versionar_agregar_etapa')
  const ruta = db.prepare('SELECT * FROM rutas_aprobacion WHERE id=?').get(target.id)
  if (!ruta) return err(res, 'Ruta no encontrada', 404)
  const orden = req.body.orden ?? db.prepare('SELECT COALESCE(MAX(orden),0)+1 AS n FROM etapas_ruta WHERE ruta_aprobacion_id=?').get(target.id).n
  const id = db.prepare('INSERT INTO etapas_ruta (ruta_aprobacion_id,orden,nombre,responsable,requiere_aprobacion,tipo,requiere_firma) VALUES (?,?,?,?,?,?,?)')
    .run(target.id, orden, req.body.nombre || 'Nueva etapa', req.body.responsable || 'Área responsable', normalizeBool(req.body.requiere_aprobacion ?? 1), req.body.tipo || 'revision', normalizeBool(req.body.requiere_firma ?? 0)).lastInsertRowid
  refreshRutaTotals(target.id)
  audit(db, req.session.user.id, 'etapas_ruta', id, 'crear', `Etapa agregada a ruta ${target.id}`)
  res.status(201).json({ id, ruta_id: target.id, versionada: target.cloned, message: target.cloned ? 'Ruta versionada y etapa creada' : 'Etapa creada' })
})

app.put('/api/rutas/:id/etapas/:etapaId', requireAuth, (req, res) => {
  if (!staffOnly(req, res)) return
  const target = cloneRutaIfLinked(req.params.id, req.session.user.id, 'versionar_actualizar_etapa')
  let e = db.prepare('SELECT * FROM etapas_ruta WHERE id=? AND ruta_aprobacion_id=?').get(req.params.etapaId, req.params.id)
  if (!e && Number(target.id) !== Number(req.params.id)) {
    const old = db.prepare('SELECT * FROM etapas_ruta WHERE id=?').get(req.params.etapaId)
    if (old) e = db.prepare('SELECT * FROM etapas_ruta WHERE ruta_aprobacion_id=? AND orden=? AND nombre=? LIMIT 1').get(target.id, old.orden, old.nombre)
  }
  if (!e) return err(res, 'Etapa no encontrada', 404)
  db.prepare('UPDATE etapas_ruta SET orden=?,nombre=?,responsable=?,requiere_aprobacion=?,tipo=?,requiere_firma=? WHERE id=? AND ruta_aprobacion_id=?')
    .run(req.body.orden ?? e.orden, req.body.nombre || e.nombre, req.body.responsable ?? e.responsable, normalizeBool(req.body.requiere_aprobacion ?? e.requiere_aprobacion), req.body.tipo || e.tipo || 'revision', normalizeBool(req.body.requiere_firma ?? e.requiere_firma), e.id, target.id)
  refreshRutaTotals(target.id)
  audit(db, req.session.user.id, 'etapas_ruta', e.id, 'actualizar', target.cloned ? 'Etapa actualizada en nueva versión de ruta' : 'Etapa actualizada desde catálogo')
  ok(res, { id:e.id, ruta_id:target.id, versionada:target.cloned, message: target.cloned ? 'Ruta versionada y etapa actualizada' : 'Etapa actualizada' })
})

app.delete('/api/rutas/:id/etapas/:etapaId', requireAuth, (req, res) => {
  if (!staffOnly(req, res)) return
  const target = cloneRutaIfLinked(req.params.id, req.session.user.id, 'versionar_eliminar_etapa')
  let etapaId = req.params.etapaId
  if (Number(target.id) !== Number(req.params.id)) {
    const old = db.prepare('SELECT * FROM etapas_ruta WHERE id=?').get(req.params.etapaId)
    const clone = old ? db.prepare('SELECT * FROM etapas_ruta WHERE ruta_aprobacion_id=? AND orden=? AND nombre=? LIMIT 1').get(target.id, old.orden, old.nombre) : null
    etapaId = clone?.id || req.params.etapaId
  }
  db.prepare('DELETE FROM etapas_ruta WHERE id=? AND ruta_aprobacion_id=?').run(etapaId, target.id)
  refreshRutaTotals(target.id)
  audit(db, req.session.user.id, 'etapas_ruta', etapaId, 'eliminar', target.cloned ? 'Etapa eliminada en nueva versión de ruta' : 'Etapa eliminada')
  ok(res, { ruta_id:target.id, versionada:target.cloned, message: target.cloned ? 'Ruta versionada y etapa eliminada' : 'Etapa eliminada' })
})

function validateCatalogEntity(entidadTipo, entidadId) {
  if (entidadTipo === 'categoria') return !!db.prepare('SELECT id FROM categorias WHERE id=?').get(entidadId)
  if (entidadTipo === 'documento') return !!db.prepare('SELECT id FROM documentos_servicio WHERE id=?').get(entidadId)
  if (entidadTipo === 'requisito') return !!db.prepare('SELECT id FROM requisitos WHERE id=?').get(entidadId)
  if (entidadTipo === 'ruta') return !!db.prepare('SELECT id FROM rutas_aprobacion WHERE id=?').get(entidadId)
  return false
}

// ARCHIVOS DEL CATALOGO / MINIO
app.get('/api/catalogo/archivos', requireAuth, (req, res) => {
  const tipo = String(req.query.entidad_tipo || '').trim()
  const id = parseInt(req.query.entidad_id, 10)
  let sql = 'SELECT id,entidad_tipo,entidad_id,nombre_archivo,descripcion,tipo_archivo,tamano,storage_provider,checksum,created_at,updated_at FROM catalogo_archivos WHERE activo=1'
  const params = []
  if (tipo) { sql += ' AND entidad_tipo=?'; params.push(tipo) }
  if (id) { sql += ' AND entidad_id=?'; params.push(id) }
  ok(res, { data: db.prepare(sql + ' ORDER BY created_at DESC').all(...params) })
})

app.post('/api/catalogo/archivos', requireAuth, async (req, res) => {
  try {
    if (!staffOnly(req, res)) return
    const entidadTipo = String(req.body.entidad_tipo || 'documento').trim()
    const entidadId = parseInt(req.body.entidad_id, 10)
    const nombre = safeName(req.body.nombre_archivo)
    const tipo = req.body.tipo_archivo || 'application/octet-stream'
    if (!['categoria','documento','requisito','ruta'].includes(entidadTipo)) return err(res, 'entidad_tipo inválido', 422)
    if (!entidadId || !validateCatalogEntity(entidadTipo, entidadId)) return err(res, 'Entidad de catálogo no encontrada', 404)
    if (!req.body.data_base64) return err(res, 'data_base64 es obligatorio', 422)
    const buffer = decodeBase64(req.body.data_base64)
    if (!buffer.length) return err(res, 'Archivo vacío', 422)
    if (buffer.length > 20 * 1024 * 1024) return err(res, 'El archivo supera 20MB', 422)
    const objectKey = `catalogo/${entidadTipo}-${entidadId}/${Date.now()}-${nombre}`
    const stored = await storeAttachmentBuffer(buffer, objectKey, tipo)
    const newId = db.prepare(`INSERT INTO catalogo_archivos (entidad_tipo,entidad_id,nombre_archivo,descripcion,tipo_archivo,tamano,storage_provider,bucket,object_key,checksum,uploaded_by,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(entidadTipo, entidadId, nombre, req.body.descripcion || null, tipo, buffer.length, stored.provider, stored.bucket, stored.objectKey, stored.checksum, req.session.user.id, now(), now()).lastInsertRowid
    audit(db, req.session.user.id, 'catalogo_archivos', newId, 'subir', `${entidadTipo} ${entidadId}: ${nombre} (${stored.provider})`)
    res.status(201).json({ id: newId, message: 'Archivo guardado', nombre_archivo: nombre, storage_provider: stored.provider, checksum: stored.checksum })
  } catch (e) {
    console.error(e)
    err(res, 'No se pudo guardar el archivo de catálogo', 500)
  }
})

app.get('/api/catalogo/archivos/:id/download', requireAuth, async (req, res) => {
  const a = db.prepare('SELECT * FROM catalogo_archivos WHERE id=? AND activo=1').get(req.params.id)
  if (!a) return err(res, 'Archivo no encontrado', 404)
  return streamStoredFile(res, a, a.nombre_archivo)
})

app.post('/api/catalogo/archivos/:id/token', requireAuth, (req, res) => {
  const a = db.prepare('SELECT * FROM catalogo_archivos WHERE id=? AND activo=1').get(req.params.id)
  if (!a) return err(res, 'Archivo no encontrado', 404)
  ok(res, createDownloadToken('catalogo_archivo', a.id, req.session.user.id, Number(req.body?.minutes || 20)))
})

app.delete('/api/catalogo/archivos/:id', requireAuth, (req, res) => {
  if (!staffOnly(req, res)) return
  db.prepare('UPDATE catalogo_archivos SET activo=0,updated_at=? WHERE id=?').run(now(), req.params.id)
  audit(db, req.session.user.id, 'catalogo_archivos', req.params.id, 'desactivar', 'Archivo de catálogo ocultado')
  ok(res, { message: 'Archivo eliminado del catálogo' })
})

// PLANTILLAS
app.get('/api/plantillas/variables', requireAuth, (req, res) => {
  ok(res, { data: availableTemplateVariables().map(v => ({ variable: `{{${v}}}`, key: v })) })
})

app.get('/api/plantillas', requireAuth, (req, res) => {
  let sql = 'SELECT p.*,c.nombre AS categoria_nombre FROM plantillas p LEFT JOIN categorias c ON p.categoria_id=c.id WHERE 1=1'
  const params = []
  if (req.query.buscar) { sql += ' AND p.nombre LIKE ?'; params.push(`%${req.query.buscar}%`) }
  ok(res, db.prepare(sql + ' ORDER BY p.nombre').all(...params))
})

app.get('/api/plantillas/:id', requireAuth, (req, res) => {
  const row = db.prepare('SELECT p.*,c.nombre AS categoria_nombre FROM plantillas p LEFT JOIN categorias c ON p.categoria_id=c.id WHERE p.id=?').get(req.params.id)
  if (!row) return err(res, 'Plantilla no encontrada', 404)
  ok(res, row)
})

app.post('/api/plantillas', requireAuth, async (req, res) => {
  if (!requireCapability(req, res, 'plantillas')) return
  try {
    let stored = { provider:'local', bucket:null, objectKey:null, checksum:null }
    let size = Number(req.body.tamano_kb || 0) * 1024
    let tipoArchivo = req.body.tipo_archivo || null
    if (req.body.data_base64) {
      const buffer = decodeBase64(req.body.data_base64)
      if (buffer.length > 20 * 1024 * 1024) return err(res, 'La plantilla supera 20MB', 422)
      const nombreArchivo = safeName(req.body.archivo || `${req.body.nombre || 'plantilla'}.${String(req.body.formato || 'txt').toLowerCase()}`)
      stored = await storeAttachmentBuffer(buffer, `plantillas/${Date.now()}-${nombreArchivo}`, tipoArchivo || 'application/octet-stream')
      size = buffer.length
    }
    const id = db.prepare('INSERT INTO plantillas (categoria_id,nombre,descripcion,tipo_documento,formato,archivo,tamano_kb,activo,contenido,storage_provider,bucket,object_key,tipo_archivo,checksum,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(req.body.categoria_id || null, req.body.nombre, req.body.descripcion, req.body.tipo_documento || 'Certificado', req.body.formato || 'HTML', req.body.archivo || null, Math.ceil(size/1024) || 1, normalizeBool(req.body.activo ?? 1), req.body.contenido || null, stored.provider, stored.bucket, stored.objectKey, tipoArchivo, stored.checksum, now(), now()).lastInsertRowid
    audit(db, req.session.user.id, 'plantillas', id, 'crear', req.body.nombre)
    res.status(201).json({ id, message: 'Creada' })
  } catch(e) { console.error(e); err(res, 'No se pudo crear la plantilla', 500) }
})

app.put('/api/plantillas/:id', requireAuth, async (req, res) => {
  if (!requireCapability(req, res, 'plantillas')) return
  const p0 = db.prepare('SELECT * FROM plantillas WHERE id=?').get(req.params.id)
  if (!p0) return err(res, 'Plantilla no encontrada', 404)
  try {
    let stored = { provider:p0.storage_provider, bucket:p0.bucket, objectKey:p0.object_key, checksum:p0.checksum }
    let sizeKb = p0.tamano_kb
    let tipoArchivo = req.body.tipo_archivo ?? p0.tipo_archivo
    let archivo = req.body.archivo ?? p0.archivo
    if (req.body.data_base64) {
      const buffer = decodeBase64(req.body.data_base64)
      if (buffer.length > 20 * 1024 * 1024) return err(res, 'La plantilla supera 20MB', 422)
      archivo = safeName(archivo || `${req.body.nombre || p0.nombre}.txt`)
      stored = await storeAttachmentBuffer(buffer, `plantillas/${Date.now()}-${archivo}`, tipoArchivo || 'application/octet-stream')
      sizeKb = Math.ceil(buffer.length/1024)
    }
    db.prepare('UPDATE plantillas SET categoria_id=?,nombre=?,descripcion=?,tipo_documento=?,formato=?,archivo=?,tamano_kb=?,activo=?,contenido=?,storage_provider=?,bucket=?,object_key=?,tipo_archivo=?,checksum=?,updated_at=? WHERE id=?')
      .run(req.body.categoria_id ?? p0.categoria_id, req.body.nombre ?? p0.nombre, req.body.descripcion ?? p0.descripcion, req.body.tipo_documento ?? p0.tipo_documento, req.body.formato ?? p0.formato, archivo, sizeKb, normalizeBool(req.body.activo ?? p0.activo), req.body.contenido ?? p0.contenido, stored.provider, stored.bucket, stored.objectKey, tipoArchivo, stored.checksum, now(), req.params.id)
    audit(db, req.session.user.id, 'plantillas', req.params.id, 'actualizar', req.body.nombre || p0.nombre)
    ok(res, { message: 'Actualizada' })
  } catch(e) { console.error(e); err(res, 'No se pudo actualizar la plantilla', 500) }
})

app.post('/api/plantillas/:id/copiar', requireAuth, (req, res) => {
  if (!requireCapability(req, res, 'plantillas')) return
  const p0 = db.prepare('SELECT * FROM plantillas WHERE id=?').get(req.params.id)
  if (!p0) return err(res, 'Plantilla no encontrada', 404)
  const id = db.prepare('INSERT INTO plantillas (categoria_id,nombre,descripcion,tipo_documento,formato,archivo,tamano_kb,activo,contenido,storage_provider,bucket,object_key,tipo_archivo,checksum,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(p0.categoria_id, `${p0.nombre} (copia)`, p0.descripcion, p0.tipo_documento, p0.formato, p0.archivo, p0.tamano_kb, 1, p0.contenido, p0.storage_provider, p0.bucket, p0.object_key, p0.tipo_archivo, p0.checksum, now(), now()).lastInsertRowid
  audit(db, req.session.user.id, 'plantillas', id, 'copiar', `Copia de ${p0.id}`)
  ok(res, { id, message: 'Plantilla copiada' })
})

app.get('/api/plantillas/:id/download', requireAuth, async (req, res) => {
  const prepared = await ensurePlantillaPdf(req.params.id)
  if (!prepared) return err(res, 'Plantilla no encontrada', 404)
  const p0 = { ...prepared, nombre_archivo: prepared.archivo || `${prepared.nombre}.pdf` }
  return streamStoredFile(res, p0, p0.nombre_archivo)
})

app.post('/api/plantillas/:id/token', requireAuth, (req, res) => {
  const p0 = db.prepare('SELECT id FROM plantillas WHERE id=?').get(req.params.id)
  if (!p0) return err(res, 'Plantilla no encontrada', 404)
  ok(res, createDownloadToken('plantilla', p0.id, req.session.user.id, Number(req.body?.minutes || 20)))
})

app.delete('/api/plantillas/:id', requireAuth, (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  db.prepare('UPDATE plantillas SET activo=0,updated_at=? WHERE id=?').run(now(), req.params.id)
  audit(db, req.session.user.id, 'plantillas', req.params.id, 'desactivar', 'Plantilla desactivada')
  ok(res, { message: 'Plantilla desactivada' })
})

// ESTUDIANTES

app.get('/api/estudiantes/me', requireAuth, (req, res) => {
  const { estudiante } = req.session
  if (!estudiante) return err(res, 'El usuario autenticado no tiene ficha de estudiante', 404)
  ok(res, estudiante)
})

app.get('/api/estudiantes/me/cursos', requireAuth, async (req, res) => {
  const { estudiante } = req.session
  if (!estudiante) return err(res, 'El usuario autenticado no tiene ficha de estudiante', 404)
  if (req.query.refresh === '1') await syncStudentAcademicData(req.session.user.id, 'refresh_courses').catch(() => null)
  ensureAcademicFallbackCourses(estudiante, 'local_consulta')
  const rows = db.prepare(`SELECT ca.id_curso_alumno,ca.id_persona,ca.id_plan_programa,ca.id_carga_curso,ca.id_curso_detalle,ca.id_plan_curso,ca.estado,ca.promedio,ca.codigo AS matricula_codigo,ca.observacion,
       ac.nombre,ac.codigo,acd.credito AS creditos,acc.grupo,acc.cerrado,acc.disponible
    FROM acad_curso_alumno ca
    LEFT JOIN acad_curso_detalle acd ON acd.id_curso_detalle=ca.id_curso_detalle
    LEFT JOIN acad_curso ac ON ac.id_curso=acd.id_curso
    LEFT JOIN acad_carga_curso acc ON acc.id_carga_curso=ca.id_carga_curso
    WHERE ca.estudiante_id=? AND ca.estado='1'
    ORDER BY ac.nombre`).all(estudiante.id)
  ok(res, rows)
})

app.get('/api/estudiantes/:id/cursos', requireAuth, (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  const rows = db.prepare(`SELECT ca.id_curso_alumno,ca.id_persona,ca.id_plan_programa,ca.id_carga_curso,ca.id_curso_detalle,ca.id_plan_curso,ca.estado,ca.promedio,ca.codigo AS matricula_codigo,ca.observacion,
       ac.nombre,ac.codigo,acd.credito AS creditos,acc.grupo,acc.cerrado,acc.disponible
    FROM acad_curso_alumno ca
    LEFT JOIN acad_curso_detalle acd ON acd.id_curso_detalle=ca.id_curso_detalle
    LEFT JOIN acad_curso ac ON ac.id_curso=acd.id_curso
    LEFT JOIN acad_carga_curso acc ON acc.id_carga_curso=ca.id_carga_curso
    WHERE ca.estudiante_id=? AND ca.estado='1'
    ORDER BY ac.nombre`).all(req.params.id)
  ok(res, rows)
})


// CONFIGURACIÓN Y OPERACIÓN DE SINCRONIZACIÓN ACADÉMICA
app.get('/api/academic-sync/config', requireAuth, (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  ok(res, { config: academicConfig(false) })
})

app.put('/api/academic-sync/config', requireAuth, (req, res) => {
  if (!['admin','secretaria_general'].includes(req.session.user.rol)) return err(res, 'Solo admin o Secretaría General pueden configurar APIs académicas', 403)
  const allowed = [
    'academic_sync_enabled','academic_sync_source','academic_sync_on_login','academic_sync_fallback_local','academic_sync_push_on_withdrawal',
    'academic_api_contract','academic_api_auth_scheme','academic_api_base_url','academic_api_token','academic_api_static_token','academic_api_student_endpoint','academic_api_courses_endpoint','academic_api_withdrawal_endpoint','academic_api_timeout_ms'
  ]
  const updates = req.body || {}
  allowed.forEach(k => {
    if (Object.prototype.hasOwnProperty.call(updates, k)) setConfigValue(k, String(updates[k] ?? ''), `Configuración académica ${k}`)
  })
  audit(db, req.session.user.id, 'academic_sync', null, 'configurar', 'Configuración de API académica actualizada')
  ok(res, { message: 'Configuración académica guardada', config: academicConfig(false) })
})

app.post('/api/academic-sync/test', requireAuth, async (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  const codigo = String(req.body?.codigo || '').trim()
  const est = codigo
    ? db.prepare('SELECT e.*,u.nombre,u.apellidos,u.dni,u.email,u.telefono FROM estudiantes e JOIN usuarios u ON u.id=e.usuario_id WHERE e.codigo_estudiante=? LIMIT 1').get(codigo)
    : (req.session.estudiante || db.prepare('SELECT e.*,u.nombre,u.apellidos,u.dni,u.email,u.telefono FROM estudiantes e JOIN usuarios u ON u.id=e.usuario_id LIMIT 1').get())
  if (!est) return err(res, 'No se encontró estudiante para probar', 404)
  const fakeUser = { nombre:est.nombre, apellidos:est.apellidos, dni:est.dni, email:est.email, telefono:est.telefono }
  try {
    const cfg = academicConfig(true)
    if (cfg.source !== 'api') return ok(res, { message:'Origen actual no es API; se usará espejo local/fallback.', config: academicConfig(false) })
    const r = await callAcademicApi(cfg.courses_endpoint, est, fakeUser)
    ok(res, { message:'Conexión API académica correcta', status:r.status, total_cursos: extractCourseArray(r.data).length, sample: r.data })
  } catch (e) {
    err(res, e.message, 502)
  }
})

app.post('/api/academic-sync/me', requireAuth, async (req, res) => {
  if (!req.session.estudiante) return err(res, 'El usuario autenticado no es estudiante', 422)
  const result = await syncStudentAcademicData(req.session.user.id, req.body?.reason || 'manual_me')
  ok(res, result)
})

app.post('/api/academic-sync/estudiantes/:id', requireAuth, async (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  const e = db.prepare('SELECT * FROM estudiantes WHERE id=?').get(req.params.id)
  if (!e) return err(res, 'Estudiante no encontrado', 404)
  const result = await syncStudentAcademicData(e.usuario_id, req.body?.reason || 'manual_admin')
  ok(res, result)
})

app.get('/api/academic-sync/runs', requireAuth, (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  const rows = db.prepare(`SELECT r.*,e.codigo_estudiante,u.nombre,u.apellidos
    FROM academic_sync_runs r
    LEFT JOIN estudiantes e ON e.id=r.estudiante_id
    LEFT JOIN usuarios u ON u.id=r.usuario_id
    ORDER BY r.created_at DESC LIMIT 200`).all()
  ok(res, rows)
})


app.get('/api/postgres/academic-health', requireAuth, async (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  ok(res, await postgresMirror.health())
})

app.get('/api/postgres/app-health', requireAuth, async (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  ok(res, await postgresAppMirror.health())
})

app.post('/api/postgres/app-sync-now', requireAuth, async (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  ok(res, await postgresAppMirror.syncNow(db))
})

app.get('/api/oracle-sync/jobs', requireAuth, (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  const rows = db.prepare('SELECT * FROM oracle_sync_jobs ORDER BY created_at DESC LIMIT 200').all()
  ok(res, rows)
})

app.post('/api/oracle-sync/jobs/:id/dispatch', requireAuth, async (req, res) => {
  if (!['admin','secretaria_general','registro_academico'].includes(req.session.user.rol)) return err(res, 'No autorizado para despachar sincronizaciones', 403)
  const result = await dispatchAcademicWithdrawalJob(Number(req.params.id))
  ok(res, result)
})

app.post('/api/academic-sync/dispatch-pending', async (req, res) => {
  if (!validSecret(req)) return err(res, 'Clave secreta inválida', 403)
  const limit = Math.min(50, Math.max(1, Number(req.body?.limit || req.query?.limit || 20)))
  const jobs = db.prepare("SELECT id FROM oracle_sync_jobs WHERE estado IN ('pendiente','pendiente_servicio','error') ORDER BY created_at ASC LIMIT ?").all(limit)
  const results = []
  for (const j of jobs) results.push({ id: j.id, result: await dispatchAcademicWithdrawalJob(j.id) })
  ok(res, { total: results.length, results })
})

app.get('/api/estudiantes/buscar', requireAuth, (req, res) => {
  const q = `%${req.query.q || ''}%`
  const rows = db.prepare(`
    SELECT e.id,e.codigo_estudiante,e.campus,e.ciclo,e.plan,e.semestre,
           u.nombre,u.apellidos,u.dni,u.email,u.telefono,
           p.nombre AS programa
    FROM estudiantes e
    JOIN usuarios u ON e.usuario_id=u.id
    JOIN programas p ON e.programa_id=p.id
    WHERE (u.nombre LIKE ? OR u.apellidos LIKE ? OR e.codigo_estudiante LIKE ? OR u.dni LIKE ?)
      AND e.estado='activo'
    ORDER BY u.apellidos LIMIT 15`).all(q, q, q, q)
  ok(res, rows)
})

app.get('/api/estudiantes', requireAuth, (_, res) => {
  const rows = db.prepare(`
    SELECT e.*,u.nombre,u.apellidos,u.email,u.dni,p.nombre AS programa,f.nombre AS facultad
    FROM estudiantes e
    JOIN usuarios u ON e.usuario_id=u.id
    JOIN programas p ON e.programa_id=p.id
    JOIN facultades f ON p.facultad_id=f.id
    ORDER BY u.apellidos LIMIT 100`).all()
  ok(res, { data: rows })
})

// PAGOS
app.get('/api/pagos', requireAuth, (req, res) => {
  const { user, estudiante } = req.session
  let where = "COALESCE(s.activo,1)=1"
  const params = []
  if (req.query.estado_pago) { where += ' AND s.estado_pago=?'; params.push(req.query.estado_pago) }
  else where += " AND s.estado_pago IN ('pendiente','validando','observado','rechazado')"
  if (!isStaff(user) && estudiante) { where += ' AND s.estudiante_id=?'; params.push(estudiante.id) }
  const rows = db.prepare(`
    SELECT s.id,s.codigo_solicitud,s.estado_pago,s.metodo_pago,s.monto_pagado,s.created_at,s.fecha_estimada,s.comprobante_pago,
           d.nombre AS documento,d.costo,u.nombre,u.apellidos,e.codigo_estudiante,
           (SELECT id FROM adjuntos_solicitud a WHERE a.solicitud_id=s.id AND a.categoria_adjunto='pago' ORDER BY a.created_at DESC LIMIT 1) AS adjunto_pago_id,
           (SELECT nombre_archivo FROM adjuntos_solicitud a WHERE a.solicitud_id=s.id AND a.categoria_adjunto='pago' ORDER BY a.created_at DESC LIMIT 1) AS adjunto_pago_nombre
    FROM solicitudes s
    JOIN documentos_servicio d ON s.documento_servicio_id=d.id
    JOIN estudiantes e ON s.estudiante_id=e.id
    JOIN usuarios u ON e.usuario_id=u.id
    WHERE ${where}
    ORDER BY CASE s.estado_pago WHEN 'validando' THEN 1 WHEN 'observado' THEN 2 WHEN 'pendiente' THEN 3 ELSE 4 END, s.fecha_estimada ASC`).all(...params)
  ok(res, { data: rows, total: rows.length, monto_total: rows.reduce((acc, r) => acc + Number(r.costo || 0), 0) })
})

app.post('/api/pagos/:id/comprobante', requireAuth, async (req, res) => {
  const solicitud = getSolicitudBasic(req.params.id)
  if (!solicitud) return err(res, 'Solicitud no encontrada', 404)
  const { user, estudiante } = req.session
  if (!isStaff(user) && estudiante && solicitud.estudiante_id !== estudiante.id) return err(res, 'No autorizado', 403)
  try {
    const nombre = safeName(req.body.nombre_archivo || `comprobante_${solicitud.codigo_solicitud}.pdf`)
    const tipo = req.body.tipo_archivo || 'application/octet-stream'
    const buffer = decodeBase64(req.body.data_base64)
    if (!buffer.length) return err(res, 'Archivo de comprobante requerido', 422)
    if (buffer.length > 15 * 1024 * 1024) return err(res, 'El comprobante supera 15MB', 422)
    const key = `${solicitud.codigo_solicitud}/pagos/${Date.now()}-${nombre}`
    const stored = await storeAttachmentBuffer(buffer, key, tipo)
    const adjId = db.prepare(`INSERT INTO adjuntos_solicitud (solicitud_id,requisito_id,nombre_archivo,ruta_archivo,tipo_archivo,tamano,progreso_upload,storage_provider,bucket,object_key,checksum,estado_validacion,categoria_adjunto,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(solicitud.id, null, nombre, `/api/adjuntos/${key}`, tipo, buffer.length, 100, stored.provider, stored.bucket, stored.objectKey, stored.checksum, 'pendiente', 'pago', now()).lastInsertRowid
    db.prepare('UPDATE solicitudes SET estado_pago=?,metodo_pago=?,comprobante_pago=?,monto_pagado=?,updated_at=? WHERE id=?')
      .run('validando', req.body.metodo_pago || solicitud.metodo_pago || 'boleta', nombre, Number(req.body.monto_pagado ?? solicitud.monto_pagado ?? 0), now(), solicitud.id)
    db.prepare('INSERT INTO historial_solicitud (solicitud_id,usuario_id,etapa,responsable,estado_anterior,estado_nuevo,observacion,fecha_accion,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(solicitud.id, user.id, 'Pago', 'Finanzas', solicitud.estado_pago, 'validando', 'Comprobante de pago cargado para validación', now(), now())
    audit(db, user.id, 'pagos', solicitud.id, 'subir_comprobante', nombre)
    ok(res, { message: 'Comprobante cargado. El pago queda en validación.', adjunto_id: adjId })
  } catch(e) { console.error(e); err(res, 'No se pudo cargar el comprobante', 500) }
})

app.put('/api/pagos/:id/validar', requireAuth, (req, res) => {
  if (!requireCapability(req, res, 'pagos')) return
  const s0 = getSolicitudBasic(req.params.id)
  if (!s0) return err(res, 'Solicitud no encontrada', 404)
  const monto = Number(req.body.monto_pagado ?? s0.monto_pagado ?? 0)
  db.prepare('UPDATE solicitudes SET estado_pago=?,monto_pagado=?,metodo_pago=COALESCE(?,metodo_pago),updated_at=? WHERE id=?').run('pagado', monto, req.body.metodo_pago || null, now(), req.params.id)
  db.prepare('INSERT INTO historial_solicitud (solicitud_id,usuario_id,etapa,responsable,estado_anterior,estado_nuevo,observacion,fecha_accion,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(req.params.id, req.session.user.id, 'Pago', 'Finanzas', s0.estado_pago, 'pagado', req.body.observacion || 'Pago validado por Finanzas', now(), now())
  audit(db, req.session.user.id, 'pagos', req.params.id, 'validar', 'Pago validado')
  ok(res, { message: 'Pago validado' })
})

app.put('/api/pagos/:id/observar', requireAuth, (req, res) => {
  if (!requireCapability(req, res, 'pagos')) return
  const s0 = getSolicitudBasic(req.params.id)
  if (!s0) return err(res, 'Solicitud no encontrada', 404)
  const obs = req.body.observacion || 'Comprobante observado por Finanzas'
  db.prepare('UPDATE solicitudes SET estado_pago=?,updated_at=? WHERE id=?').run('observado', now(), req.params.id)
  db.prepare('INSERT INTO historial_solicitud (solicitud_id,usuario_id,etapa,responsable,estado_anterior,estado_nuevo,observacion,fecha_accion,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(req.params.id, req.session.user.id, 'Pago', 'Finanzas', s0.estado_pago, 'observado', obs, now(), now())
  audit(db, req.session.user.id, 'pagos', req.params.id, 'observar', obs)
  ok(res, { message: 'Pago observado' })
})

app.put('/api/pagos/:id/rechazar', requireAuth, (req, res) => {
  if (!requireCapability(req, res, 'pagos')) return
  const s0 = getSolicitudBasic(req.params.id)
  if (!s0) return err(res, 'Solicitud no encontrada', 404)
  const obs = req.body.observacion || 'Comprobante rechazado por Finanzas'
  db.prepare('UPDATE solicitudes SET estado_pago=?,updated_at=? WHERE id=?').run('rechazado', now(), req.params.id)
  db.prepare('INSERT INTO historial_solicitud (solicitud_id,usuario_id,etapa,responsable,estado_anterior,estado_nuevo,observacion,fecha_accion,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(req.params.id, req.session.user.id, 'Pago', 'Finanzas', s0.estado_pago, 'rechazado', obs, now(), now())
  audit(db, req.session.user.id, 'pagos', req.params.id, 'rechazar', obs)
  ok(res, { message: 'Pago rechazado' })
})

function reportFilters(req) {
  const where = ['COALESCE(s.activo,1)=1']
  const params = []
  if (req.query.fecha_desde) { where.push('date(s.created_at) >= date(?)'); params.push(req.query.fecha_desde) }
  if (req.query.fecha_hasta) { where.push('date(s.created_at) <= date(?)'); params.push(req.query.fecha_hasta) }
  if (req.query.estado) { where.push('s.estado=?'); params.push(req.query.estado) }
  if (req.query.estado_pago) { where.push('s.estado_pago=?'); params.push(req.query.estado_pago) }
  if (req.query.documento) { where.push('d.nombre LIKE ?'); params.push(`%${req.query.documento}%`) }
  if (req.query.estudiante) { where.push('(u.nombre LIKE ? OR u.apellidos LIKE ? OR e.codigo_estudiante LIKE ?)'); const q=`%${req.query.estudiante}%`; params.push(q,q,q) }
  if (req.query.responsable) { where.push('(d.responsable LIKE ? OR s.etapa_actual IN (SELECT orden FROM solicitud_etapas se WHERE se.solicitud_id=s.id AND se.responsable LIKE ?))'); const q=`%${req.query.responsable}%`; params.push(q,q) }
  return { where: where.join(' AND '), params }
}
function solicitudesReporteRows(req) {
  const f = reportFilters(req)
  return db.prepare(`SELECT s.codigo_solicitud,s.created_at,s.estado,s.estado_pago,s.prioridad,s.campus,s.progreso,s.fecha_estimada,d.nombre AS documento,d.codigo AS documento_codigo,d.responsable,d.costo,u.nombre,u.apellidos,e.codigo_estudiante,p.nombre AS programa
    FROM solicitudes s JOIN documentos_servicio d ON s.documento_servicio_id=d.id JOIN estudiantes e ON s.estudiante_id=e.id JOIN usuarios u ON e.usuario_id=u.id JOIN programas p ON e.programa_id=p.id
    WHERE ${f.where} ORDER BY s.created_at DESC LIMIT 5000`).all(...f.params)
}
function pagosReporteRows(req) {
  const f = reportFilters(req)
  return db.prepare(`SELECT s.codigo_solicitud,s.created_at,s.estado_pago,s.metodo_pago,s.monto_pagado,d.nombre AS documento,d.costo,u.nombre,u.apellidos,e.codigo_estudiante,
    (SELECT nombre_archivo FROM adjuntos_solicitud a WHERE a.solicitud_id=s.id AND a.categoria_adjunto='pago' ORDER BY a.created_at DESC LIMIT 1) AS comprobante
    FROM solicitudes s JOIN documentos_servicio d ON s.documento_servicio_id=d.id JOIN estudiantes e ON s.estudiante_id=e.id JOIN usuarios u ON e.usuario_id=u.id
    WHERE ${f.where} ORDER BY s.created_at DESC LIMIT 5000`).all(...f.params)
}
function auditoriaReporteRows(req) {
  const where = []
  const params = []
  if (req.query.fecha_desde) { where.push('date(a.created_at) >= date(?)'); params.push(req.query.fecha_desde) }
  if (req.query.fecha_hasta) { where.push('date(a.created_at) <= date(?)'); params.push(req.query.fecha_hasta) }
  if (req.query.responsable) { where.push('(u.nombre LIKE ? OR u.apellidos LIKE ? OR u.email LIKE ? OR a.accion LIKE ? OR a.entidad LIKE ?)'); const q=`%${req.query.responsable}%`; params.push(q,q,q,q,q) }
  const wh = where.length ? 'WHERE ' + where.join(' AND ') : ''
  return db.prepare(`SELECT a.created_at,u.nombre,u.apellidos,u.email,a.entidad,a.entidad_id,a.accion,a.detalle FROM auditoria_eventos a LEFT JOIN usuarios u ON a.usuario_id=u.id ${wh} ORDER BY a.created_at DESC LIMIT 5000`).all(...params)
}
function excelXml(sheetName, headers, rows) {
  const cell = v => `<Cell><Data ss:Type="String">${escapeHtml(v ?? '')}</Data></Cell>`
  return `<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Styles><Style ss:ID="h"><Font ss:Bold="1"/><Interior ss:Color="#D9EAF7" ss:Pattern="Solid"/></Style></Styles>
<Worksheet ss:Name="${escapeHtml(sheetName)}"><Table>
<Row>${headers.map(h=>`<Cell ss:StyleID="h"><Data ss:Type="String">${escapeHtml(h)}</Data></Cell>`).join('')}</Row>
${rows.map(r=>`<Row>${headers.map(h=>cell(r[h])).join('')}</Row>`).join('\n')}
</Table></Worksheet></Workbook>`
}
function sendExcel(res, filename, xml) {
  res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
  res.send(xml)
}
function assertReport(req, res, cap='reportes') {
  if (!hasCapability(req.session.user, cap) && !hasCapability(req.session.user, 'auditoria') && req.session.user.rol !== 'admin') { err(res, 'No autorizado para exportar reportes', 403); return false }
  return true
}

app.get('/api/reportes/solicitudes.xls', requireAuth, (req, res) => {
  if (!assertReport(req, res, 'reportes')) return
  const rows = solicitudesReporteRows(req).map(r => ({ Codigo:r.codigo_solicitud, Fecha:r.created_at, Estudiante:`${r.nombre} ${r.apellidos}`, CodigoAlumno:r.codigo_estudiante, Programa:r.programa, Documento:r.documento, Responsable:r.responsable, Campus:r.campus, Prioridad:r.prioridad, Estado:r.estado, Pago:r.estado_pago, Progreso:`${r.progreso}%`, Plazo:r.fecha_estimada }))
  audit(db, req.session.user.id, 'reportes', null, 'exportar_excel_solicitudes', `${rows.length} registros`)
  sendExcel(res, 'solicitudes_lamb.xls', excelXml('Solicitudes', Object.keys(rows[0] || { Codigo:'', Fecha:'', Estudiante:'', CodigoAlumno:'', Programa:'', Documento:'', Responsable:'', Campus:'', Prioridad:'', Estado:'', Pago:'', Progreso:'', Plazo:'' }), rows))
})
app.get('/api/reportes/pagos.xls', requireAuth, (req, res) => {
  if (!assertReport(req, res, 'reportes_pagos')) return
  const rows = pagosReporteRows(req).map(r => ({ Codigo:r.codigo_solicitud, Fecha:r.created_at, Estudiante:`${r.nombre} ${r.apellidos}`, CodigoAlumno:r.codigo_estudiante, Documento:r.documento, MontoReferencial:r.costo, MontoPagado:r.monto_pagado, Metodo:r.metodo_pago, EstadoPago:r.estado_pago, Comprobante:r.comprobante || '' }))
  audit(db, req.session.user.id, 'reportes', null, 'exportar_excel_pagos', `${rows.length} registros`)
  sendExcel(res, 'pagos_lamb.xls', excelXml('Pagos', Object.keys(rows[0] || { Codigo:'', Fecha:'', Estudiante:'', CodigoAlumno:'', Documento:'', MontoReferencial:'', MontoPagado:'', Metodo:'', EstadoPago:'', Comprobante:'' }), rows))
})
app.get('/api/reportes/auditoria.xls', requireAuth, (req, res) => {
  if (!assertReport(req, res, 'auditoria')) return
  const rows = auditoriaReporteRows(req).map(r => ({ Fecha:r.created_at, Usuario:r.nombre ? `${r.nombre} ${r.apellidos}` : 'Sistema', Email:r.email || '', Entidad:r.entidad, EntidadId:r.entidad_id || '', Accion:r.accion, Detalle:r.detalle || '' }))
  audit(db, req.session.user.id, 'reportes', null, 'exportar_excel_auditoria', `${rows.length} registros`)
  sendExcel(res, 'auditoria_lamb.xls', excelXml('Auditoria', Object.keys(rows[0] || { Fecha:'', Usuario:'', Email:'', Entidad:'', EntidadId:'', Accion:'', Detalle:'' }), rows))
})
app.get('/api/reportes/tramites.pdf', requireAuth, (req, res) => {
  if (!assertReport(req, res, 'reportes')) return
  const rows = solicitudesReporteRows(req)
  const byEstado = rows.reduce((acc,r)=>{acc[r.estado]=(acc[r.estado]||0)+1; return acc}, {})
  const lines = ['Reporte formal de tramites', `Generado: ${new Date().toLocaleString('es-PE')}`, `Total: ${rows.length}`, '', 'Estados:', ...Object.entries(byEstado).map(([k,v])=>`${k}: ${v}`), '', 'Primeros registros:', ...rows.slice(0,35).map(r=>`${r.codigo_solicitud} - ${r.documento} - ${r.nombre} ${r.apellidos} - ${r.estado}`)]
  const pdf = buildSimplePdf('Reporte de tramites LAMB', lines)
  audit(db, req.session.user.id, 'reportes', null, 'exportar_pdf_tramites', `${rows.length} registros`)
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', 'attachment; filename="reporte_tramites_lamb.pdf"')
  res.send(pdf)
})


app.post('/api/solicitudes/:id/sync-academico', requireAuth, async (req, res) => {
  if (!hasCapability(req.session.user, 'emision') && !hasCapability(req.session.user, 'vb') && req.session.user.rol !== 'admin') return err(res, 'No autorizado para sincronizar académico', 403)
  const result = await processRetiroAcademico(parseInt(req.params.id,10), req.session.user.id)
  ok(res, result)
})

// NOTIFICACIONES
app.get('/api/notificaciones', requireAuth, (req, res) => {
  const uid = parseInt(req.query.usuario_id, 10) || req.session.user.id
  if (uid !== req.session.user.id && !isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  const data = db.prepare('SELECT * FROM notificaciones WHERE usuario_id=? ORDER BY created_at DESC').all(uid)
  const no_leidas = db.prepare('SELECT COUNT(*) AS c FROM notificaciones WHERE usuario_id=? AND leida=0').get(uid).c
  ok(res, { data, no_leidas })
})

app.put('/api/notificaciones/leer-todas', requireAuth, (req, res) => {
  const uid = parseInt(req.query.usuario_id, 10) || req.session.user.id
  db.prepare('UPDATE notificaciones SET leida=1,updated_at=? WHERE usuario_id=?').run(now(), uid)
  ok(res, { message: 'Todas marcadas' })
})

app.put('/api/notificaciones/:id/leer', requireAuth, (req, res) => {
  db.prepare('UPDATE notificaciones SET leida=1,updated_at=? WHERE id=?').run(now(), req.params.id)
  ok(res, { message: 'Leída' })
})

// INSTITUCIONES
app.get('/api/instituciones', requireAuth, (_, res) => ok(res, db.prepare('SELECT * FROM instituciones ORDER BY nombre').all()))
app.post('/api/instituciones', requireAuth, (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  const id = db.prepare('INSERT INTO instituciones (nombre,tipo,pais,ciudad,contacto,email,activo) VALUES (?,?,?,?,?,?,1)').run(req.body.nombre, req.body.tipo, req.body.pais || 'Perú', req.body.ciudad, req.body.contacto, req.body.email).lastInsertRowid
  res.status(201).json({ id })
})
app.put('/api/instituciones/:id', requireAuth, (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  db.prepare('UPDATE instituciones SET nombre=?,tipo=?,pais=?,ciudad=?,contacto=?,email=?,activo=? WHERE id=?').run(req.body.nombre, req.body.tipo, req.body.pais, req.body.ciudad, req.body.contacto, req.body.email, normalizeBool(req.body.activo ?? 1), req.params.id)
  ok(res, { message: 'Actualizada' })
})
app.delete('/api/instituciones/:id', requireAuth, (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  db.prepare('DELETE FROM instituciones WHERE id=?').run(req.params.id)
  ok(res, { message: 'Eliminada' })
})

// USUARIOS
app.get('/api/roles', requireAuth, (req, res) => {
  ok(res, [
    { value:'admin', label:'Administrador', area:'DTI / Gobierno del sistema' },
    { value:'secretaria_general', label:'Secretaría General', area:'Secretaría General' },
    { value:'secretaria', label:'Secretaría', area:'Mesa de partes' },
    { value:'finanzas', label:'Finanzas', area:'Pagos y comprobantes' },
    { value:'registro_academico', label:'Registro Académico', area:'Validación académica' },
    { value:'consejo_facultad', label:'Consejo de Facultad', area:'Aprobación colegiada' },
    { value:'consejo_universitario', label:'Consejo Universitario', area:'Aprobación superior' },
    { value:'rectorado', label:'Rectorado', area:'Firma final' },
    { value:'estudiante', label:'Estudiante', area:'Portal alumno' },
  ])
})

app.get('/api/programas', requireAuth, (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  ok(res, db.prepare('SELECT p.*,f.nombre AS facultad FROM programas p JOIN facultades f ON p.facultad_id=f.id WHERE p.activo=1 ORDER BY f.nombre,p.nombre').all())
})

function ensureStudentForUser(userId, body) {
  if (body.rol !== 'estudiante') return
  const exists = db.prepare('SELECT id FROM estudiantes WHERE usuario_id=?').get(userId)
  if (exists) return
  const programaId = Number(body.programa_id || 1)
  const codigo = body.codigo_estudiante || `${new Date().getFullYear()}${pad(userId,6)}`
  db.prepare('INSERT INTO estudiantes (usuario_id,programa_id,codigo_estudiante,dni,telefono,campus,ciclo,plan,semestre,estado) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(userId, programaId, codigo, body.dni || null, body.telefono || null, body.campus || 'Lima', Number(body.ciclo || 1), body.plan || '2026-1', body.semestre || '2026-1', 'activo')
}

app.get('/api/usuarios', requireAuth, (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  ok(res, db.prepare(`SELECT u.id,u.nombre,u.apellidos,u.email,u.rol,u.dni,u.telefono,u.cargo,u.unidad,u.activo,u.created_at,e.id AS estudiante_id,e.codigo_estudiante,e.programa_id,e.campus,e.ciclo,e.plan,e.semestre
    FROM usuarios u LEFT JOIN estudiantes e ON e.usuario_id=u.id ORDER BY u.apellidos,u.nombre`).all())
})
app.post('/api/usuarios', requireAuth, (req, res) => {
  if (!canManageUsers(req.session.user)) return err(res, 'No autorizado', 403)
  try {
    const id = db.prepare('INSERT INTO usuarios (nombre,apellidos,email,password,rol,dni,telefono,cargo,unidad,activo,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(req.body.nombre, req.body.apellidos, String(req.body.email || '').toLowerCase(), bcrypt.hashSync(req.body.password || '123456', 10), req.body.rol || 'estudiante', req.body.dni || null, req.body.telefono || null, req.body.cargo || null, req.body.unidad || null, normalizeBool(req.body.activo ?? 1), now(), now()).lastInsertRowid
    ensureStudentForUser(id, req.body)
    audit(db, req.session.user.id, 'usuarios', id, 'crear', req.body.email)
    res.status(201).json({ id })
  } catch(e) { err(res, e.message.includes('UNIQUE') ? 'El correo o código ya existe' : 'No se pudo crear usuario', 422) }
})
app.put('/api/usuarios/:id', requireAuth, (req, res) => {
  if (!canManageUsers(req.session.user)) return err(res, 'No autorizado', 403)
  const u0 = db.prepare('SELECT * FROM usuarios WHERE id=?').get(req.params.id)
  if (!u0) return err(res, 'Usuario no encontrado', 404)
  try {
    db.prepare('UPDATE usuarios SET nombre=?,apellidos=?,email=?,rol=?,dni=?,telefono=?,cargo=?,unidad=?,activo=?,updated_at=? WHERE id=?')
      .run(req.body.nombre ?? u0.nombre, req.body.apellidos ?? u0.apellidos, String(req.body.email || u0.email).toLowerCase(), req.body.rol ?? u0.rol, req.body.dni ?? u0.dni, req.body.telefono ?? u0.telefono, req.body.cargo ?? u0.cargo, req.body.unidad ?? u0.unidad, normalizeBool(req.body.activo ?? u0.activo), now(), req.params.id)
    if (req.body.password) db.prepare('UPDATE usuarios SET password=?,updated_at=? WHERE id=?').run(bcrypt.hashSync(req.body.password,10), now(), req.params.id)
    ensureStudentForUser(Number(req.params.id), { ...req.body, rol: req.body.rol ?? u0.rol })
    const est = db.prepare('SELECT * FROM estudiantes WHERE usuario_id=?').get(req.params.id)
    if (est && (req.body.programa_id || req.body.codigo_estudiante || req.body.campus || req.body.ciclo || req.body.plan || req.body.semestre)) {
      db.prepare('UPDATE estudiantes SET programa_id=?,codigo_estudiante=?,dni=?,telefono=?,campus=?,ciclo=?,plan=?,semestre=?,estado=? WHERE usuario_id=?')
        .run(req.body.programa_id ?? est.programa_id, req.body.codigo_estudiante ?? est.codigo_estudiante, req.body.dni ?? est.dni, req.body.telefono ?? est.telefono, req.body.campus ?? est.campus, req.body.ciclo ?? est.ciclo, req.body.plan ?? est.plan, req.body.semestre ?? est.semestre, req.body.estudiante_estado || est.estado, req.params.id)
    }
    audit(db, req.session.user.id, 'usuarios', req.params.id, 'actualizar', req.body.email || u0.email)
    ok(res, { message: 'Actualizado' })
  } catch(e) { err(res, e.message.includes('UNIQUE') ? 'El correo o código ya existe' : 'No se pudo actualizar usuario', 422) }
})
app.put('/api/usuarios/:id/password', requireAuth, (req, res) => {
  if (!canManageUsers(req.session.user)) return err(res, 'No autorizado', 403)
  const password = String(req.body.password || '').trim()
  if (password.length < 6) return err(res, 'La contraseña debe tener al menos 6 caracteres', 422)
  db.prepare('UPDATE usuarios SET password=?,updated_at=? WHERE id=?').run(bcrypt.hashSync(password, 10), now(), req.params.id)
  audit(db, req.session.user.id, 'usuarios', req.params.id, 'reset_password', 'Contraseña actualizada por admin')
  ok(res, { message: 'Contraseña actualizada' })
})
app.delete('/api/usuarios/:id', requireAuth, (req, res) => {
  if (!isStaff(req.session.user)) return err(res, 'No autorizado', 403)
  if (Number(req.params.id) === req.session.user.id) return err(res, 'No puedes eliminar tu propio usuario', 422)
  db.prepare('UPDATE usuarios SET activo=0,updated_at=? WHERE id=?').run(now(), req.params.id)
  audit(db, req.session.user.id, 'usuarios', req.params.id, 'desactivar', 'Usuario desactivado')
  ok(res, { message: 'Usuario desactivado' })
})



// CHATBOT DE CONSULTAS
function chatbotEnabledPayload() {
  const enabled = String(getConfigValue('chatbot_enabled', '1')) === '1'
  const welcome = getConfigValue('chatbot_welcome', 'Hola, soy el asistente LAMB. Puedo ayudarte con trámites, requisitos, pagos, adjuntos, estados, firmas, VB y aprobaciones de consejo.')
  return { enabled, welcome }
}

function normalizeText(input) {
  return String(input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function findSolicitudCode(text) {
  const m = String(text || '').match(/LAMB-\d{4}-\d{4}|SOL-\d{4}-\d{4}|[A-Z]{2,5}-\d{4}-\d{3,5}/i)
  return m ? m[0].toUpperCase() : null
}

function getChatConversation(userId, conversationId) {
  if (conversationId) {
    const row = db.prepare('SELECT * FROM chat_conversaciones WHERE id=? AND usuario_id=?').get(conversationId, userId)
    if (row) return row.id
  }
  const open = db.prepare("SELECT id FROM chat_conversaciones WHERE usuario_id=? AND estado='abierta' ORDER BY updated_at DESC LIMIT 1").get(userId)
  if (open) return open.id
  return db.prepare('INSERT INTO chat_conversaciones (usuario_id,titulo,canal,estado,created_at,updated_at) VALUES (?,?,?,?,?,?)')
    .run(userId, 'Consulta asistente', 'web', 'abierta', now(), now()).lastInsertRowid
}

function getSolicitudContextForUser(user, estudiante, codeOrId) {
  let where = 's.id=?'
  let param = codeOrId
  if (typeof codeOrId === 'string' && !/^\d+$/.test(codeOrId)) { where = 'upper(s.codigo_solicitud)=upper(?)'; param = codeOrId }
  const row = db.prepare(`
    SELECT s.*,d.nombre AS documento,d.codigo AS documento_codigo,d.descripcion AS documento_descripcion,d.costo,d.dias_habiles,
           c.nombre AS categoria,u.nombre,u.apellidos,e.codigo_estudiante,p.nombre AS programa,f.nombre AS facultad
    FROM solicitudes s
    JOIN documentos_servicio d ON s.documento_servicio_id=d.id
    JOIN categorias c ON d.categoria_id=c.id
    JOIN estudiantes e ON s.estudiante_id=e.id
    JOIN usuarios u ON e.usuario_id=u.id
    JOIN programas p ON e.programa_id=p.id
    JOIN facultades f ON p.facultad_id=f.id
    WHERE ${where}`).get(param)
  if (!row) return null
  if (!isStaff(user) && estudiante && row.estudiante_id !== estudiante.id) return null
  row.requisitos = db.prepare(`SELECT r.nombre,r.descripcion,r.obligatorio,r.tipo,COALESCE(sr.estado,'pendiente') AS estado,COALESCE(sr.observacion,'') AS observacion
    FROM requisitos r LEFT JOIN solicitud_requisitos sr ON sr.requisito_id=r.id AND sr.solicitud_id=?
    WHERE r.documento_servicio_id=? AND r.activo=1 ORDER BY r.orden`).all(row.id, row.documento_servicio_id)
  row.etapas = db.prepare('SELECT orden,nombre,responsable,tipo,estado,acta_numero,acuerdo,observacion FROM solicitud_etapas WHERE solicitud_id=? ORDER BY orden,id').all(row.id)
  row.adjuntos = db.prepare('SELECT id,nombre_archivo,tipo_archivo,tamano,estado_validacion,created_at FROM adjuntos_solicitud WHERE solicitud_id=? ORDER BY created_at DESC').all(row.id)
  return row
}

function estadoLegible(v) {
  const map = { enviada:'Enviada', en_proceso:'En proceso', en_revision:'En revisión', aprobada:'Aprobada', emitida:'Emitida', entregada:'Entregada', rechazada:'Rechazada', observada:'Observada', pendiente:'Pendiente', validando:'Validando' }
  return map[v] || String(v || 'Pendiente')
}

function answerChat(message, session) {
  const { user, estudiante } = session
  const text = normalizeText(message)
  const raw = String(message || '')
  const code = findSolicitudCode(raw)
  const isAdmin = isStaff(user)
  const context = { user_role: user.rol, intent: 'general' }

  if (/\b(hola|buenas|ayuda|que puedes|menu)\b/.test(text) && text.length < 80) {
    context.intent = 'saludo'
    return { reply: `${getConfigValue('chatbot_welcome', 'Hola, soy el asistente LAMB.')}\n\nPuedes preguntarme por: estado de solicitudes, requisitos, pagos pendientes, cómo adjuntar archivos, flujo de VB/firma/consejo, servicios disponibles o indicadores de bandeja.`, context }
  }

  if (code) {
    const sctx = getSolicitudContextForUser(user, estudiante, code)
    context.intent = 'detalle_solicitud'
    context.codigo = code
    if (!sctx) return { reply: `No encontré una solicitud accesible con el código ${code}. Verifica el código o consulta desde el usuario propietario del trámite.`, context }
    const reqPend = sctx.requisitos.filter(r => Number(r.obligatorio) === 1 && !['aprobado','validado','adjuntado'].includes(r.estado))
    const etapaActiva = sctx.etapas.find(e => !['aprobada','firmada','omitida'].includes(e.estado)) || sctx.etapas[sctx.etapas.length - 1]
    return { reply: `Solicitud ${sctx.codigo_solicitud}: ${sctx.documento}.\nEstado: ${estadoLegible(sctx.estado)} (${sctx.progreso || 0}% de avance).\nPago: ${estadoLegible(sctx.estado_pago)}. Monto referencial: S/ ${Number(sctx.costo || sctx.monto_pagado || 0).toFixed(2)}.\nEtapa actual: ${etapaActiva ? `${etapaActiva.orden}. ${etapaActiva.nombre} — ${estadoLegible(etapaActiva.estado)}` : 'Sin etapa registrada'}.\nRequisitos pendientes obligatorios: ${reqPend.length ? reqPend.map(r => r.nombre).join(', ') : 'ninguno'}.\nAdjuntos registrados: ${sctx.adjuntos.length}.\nFecha estimada: ${sctx.fecha_estimada || 'por confirmar'}.`, context }
  }

  if (/\b(mis solicitudes|estado|seguimiento|tramites|mis tramites)\b/.test(text)) {
    context.intent = 'mis_solicitudes'
    let rows
    if (isAdmin && /\b(pendiente|bandeja|revision|todas|admin)\b/.test(text)) {
      rows = db.prepare(`SELECT s.codigo_solicitud,s.estado,s.progreso,s.prioridad,d.nombre AS documento,u.nombre,u.apellidos
        FROM solicitudes s JOIN documentos_servicio d ON s.documento_servicio_id=d.id JOIN estudiantes e ON s.estudiante_id=e.id JOIN usuarios u ON e.usuario_id=u.id
        ORDER BY s.updated_at DESC LIMIT 8`).all()
      return { reply: `Últimos trámites en bandeja:\n${rows.map(r => `• ${r.codigo_solicitud}: ${r.documento} — ${estadoLegible(r.estado)} (${r.progreso || 0}%) — ${r.nombre} ${r.apellidos}`).join('\n')}`, context }
    }
    if (!estudiante) return { reply: 'Para ver solicitudes personales necesito que ingreses con una cuenta de estudiante. Como usuario administrativo puedes consultar la bandeja admin.', context }
    rows = db.prepare(`SELECT s.codigo_solicitud,s.estado,s.progreso,s.estado_pago,s.fecha_estimada,d.nombre AS documento
      FROM solicitudes s JOIN documentos_servicio d ON s.documento_servicio_id=d.id WHERE s.estudiante_id=? ORDER BY s.created_at DESC LIMIT 8`).all(estudiante.id)
    return { reply: rows.length ? `Tus últimas solicitudes:\n${rows.map(r => `• ${r.codigo_solicitud}: ${r.documento} — ${estadoLegible(r.estado)} (${r.progreso || 0}%) — pago ${estadoLegible(r.estado_pago)} — entrega ${r.fecha_estimada || 'por confirmar'}`).join('\n')}` : 'Aún no tienes solicitudes registradas. Puedes crear una desde “Nueva solicitud”.', context }
  }

  if (/\b(requisito|requisitos|documentos necesito|que necesito)\b/.test(text)) {
    context.intent = 'requisitos'
    const docs = db.prepare(`SELECT d.id,d.nombre,d.codigo,d.costo,d.dias_habiles,c.nombre AS categoria
      FROM documentos_servicio d JOIN categorias c ON d.categoria_id=c.id WHERE d.activo=1 ORDER BY c.orden,d.codigo`).all()
    const matched = docs.find(d => text.includes(normalizeText(d.nombre)) || text.includes(normalizeText(d.codigo))) || docs.find(d => normalizeText(d.nombre).split(' ').some(w => w.length > 4 && text.includes(w)))
    if (matched) {
      const reqs = db.prepare('SELECT nombre,descripcion,obligatorio,tipo FROM requisitos WHERE documento_servicio_id=? AND activo=1 ORDER BY orden').all(matched.id)
      return { reply: `Para ${matched.nombre} (${matched.codigo}) se consideran estos requisitos:\n${reqs.map(r => `• ${r.nombre}${r.obligatorio ? ' (obligatorio)' : ''}${r.tipo === 'automatico' ? ' — validación automática' : ''}`).join('\n')}\nCosto: S/ ${Number(matched.costo || 0).toFixed(2)}. Plazo referencial: ${matched.dias_habiles || 0} días hábiles.`, context }
    }
    return { reply: `Indícame el nombre del trámite para listar sus requisitos. Servicios disponibles principales:\n${docs.slice(0,10).map(d => `• ${d.codigo}: ${d.nombre}`).join('\n')}`, context }
  }

  if (/\b(adjuntar|archivo|subir|pdf|comprobante|anexo)\b/.test(text)) {
    context.intent = 'adjuntos'
    return { reply: 'Para adjuntar un archivo: abre la solicitud, ubica la sección de requisitos/adjuntos, selecciona el requisito correspondiente y sube el PDF o imagen. El sistema guarda el archivo en almacenamiento persistente (MinIO si está disponible, con respaldo local) y marca el requisito como “adjuntado” para revisión.', context }
  }

  if (/\b(pago|pagos|deuda|monto|tesoreria|tesorería)\b/.test(text)) {
    context.intent = 'pagos'
    let rows
    if (isAdmin) rows = db.prepare(`SELECT s.codigo_solicitud,s.estado_pago,d.nombre AS documento,d.costo,u.nombre,u.apellidos FROM solicitudes s JOIN documentos_servicio d ON s.documento_servicio_id=d.id JOIN estudiantes e ON s.estudiante_id=e.id JOIN usuarios u ON e.usuario_id=u.id WHERE s.estado_pago IN ('pendiente','validando') ORDER BY s.created_at DESC LIMIT 8`).all()
    else if (estudiante) rows = db.prepare(`SELECT s.codigo_solicitud,s.estado_pago,d.nombre AS documento,d.costo FROM solicitudes s JOIN documentos_servicio d ON s.documento_servicio_id=d.id WHERE s.estudiante_id=? AND s.estado_pago IN ('pendiente','validando') ORDER BY s.created_at DESC`).all(estudiante.id)
    else rows = []
    const total = rows.reduce((a,r)=>a+Number(r.costo||0),0)
    return { reply: rows.length ? `Pagos pendientes o en validación:\n${rows.map(r => `• ${r.codigo_solicitud}: ${r.documento} — ${estadoLegible(r.estado_pago)} — S/ ${Number(r.costo || 0).toFixed(2)}`).join('\n')}\nTotal referencial: S/ ${total.toFixed(2)}.` : 'No encuentro pagos pendientes para tu usuario actual.', context }
  }

  if (/\b(firma|firmas|vb|visto bueno|consejo|aprobacion|aprobación|acta|acuerdo)\b/.test(text)) {
    context.intent = 'flujo_aprobacion'
    const firmas = db.prepare('SELECT nombre,cargo,unidad,tipo,modo,activo FROM firmas_config WHERE activo=1 ORDER BY orden,id').all()
    return { reply: `El flujo implementado contempla validación de requisitos, VB de Secretaría General, aprobación de Consejo de Facultad, aprobación de Consejo Universitario y firmas configurables.\nConfiguraciones activas:\n${firmas.map(f => `• ${f.tipo.toUpperCase()}: ${f.nombre} — ${f.cargo}${f.modo === 'automatico' ? ' (automático)' : ' (manual)'}`).join('\n')}\nEn admin puedes ajustar firmantes, cargos, modo y sello desde Configuración.`, context }
  }

  if (/\b(servicio|servicios|catalogo|catálogo|certificado|constancia|diploma|tramite disponible)\b/.test(text)) {
    context.intent = 'catalogo'
    const docs = db.prepare(`SELECT d.codigo,d.nombre,d.costo,d.dias_habiles,c.nombre AS categoria FROM documentos_servicio d JOIN categorias c ON d.categoria_id=c.id WHERE d.activo=1 ORDER BY c.orden,d.codigo LIMIT 14`).all()
    return { reply: `Servicios activos del catálogo:\n${docs.map(d => `• ${d.codigo}: ${d.nombre} (${d.categoria}) — S/ ${Number(d.costo || 0).toFixed(2)}, ${d.dias_habiles || 0} días hábiles`).join('\n')}`, context }
  }

  if (isAdmin && /\b(cuantos|cuántos|indicador|estadistica|estadística|resumen|dashboard)\b/.test(text)) {
    context.intent = 'indicadores_admin'
    const stats = db.prepare(`SELECT estado,COUNT(*) AS total FROM solicitudes GROUP BY estado ORDER BY total DESC`).all()
    const pagos = db.prepare(`SELECT estado_pago,COUNT(*) AS total FROM solicitudes GROUP BY estado_pago ORDER BY total DESC`).all()
    return { reply: `Resumen administrativo:\nEstados de trámites:\n${stats.map(s => `• ${estadoLegible(s.estado)}: ${s.total}`).join('\n')}\nPagos:\n${pagos.map(p => `• ${estadoLegible(p.estado_pago)}: ${p.total}`).join('\n')}`, context }
  }

  context.intent = 'fallback'
  return { reply: 'Puedo ayudarte con consultas del sistema LAMB: estado de trámites, requisitos, pagos, adjuntos, firmas, VB, consejo, catálogo y bandeja admin. Para consultar un trámite específico, envíame su código de solicitud.', context }
}

app.get('/api/chat/status', requireAuth, (req, res) => ok(res, chatbotEnabledPayload()))

app.get('/api/chat/history', requireAuth, (req, res) => {
  const conversationId = getChatConversation(req.session.user.id, req.query.conversation_id)
  const messages = db.prepare('SELECT id,rol,contenido,intencion,created_at FROM chat_mensajes WHERE conversacion_id=? ORDER BY created_at ASC LIMIT 80').all(conversationId)
  ok(res, { conversation_id: conversationId, messages, ...chatbotEnabledPayload() })
})

app.post('/api/chat/message', requireAuth, (req, res) => {
  const status = chatbotEnabledPayload()
  if (!status.enabled) return err(res, 'El chatbot de consultas está deshabilitado temporalmente.', 423)
  const message = String(req.body.message || '').trim()
  if (!message) return err(res, 'Mensaje requerido', 422)
  if (message.length > 1200) return err(res, 'El mensaje supera el límite permitido', 422)
  const conversationId = getChatConversation(req.session.user.id, req.body.conversation_id)
  db.prepare('INSERT INTO chat_mensajes (conversacion_id,usuario_id,rol,contenido,created_at) VALUES (?,?,?,?,?)')
    .run(conversationId, req.session.user.id, 'user', message, now())
  const out = answerChat(message, req.session)
  db.prepare('INSERT INTO chat_mensajes (conversacion_id,usuario_id,rol,contenido,intencion,contexto_json,created_at) VALUES (?,?,?,?,?,?,?)')
    .run(conversationId, req.session.user.id, 'assistant', out.reply, out.context.intent, JSON.stringify(out.context), now())
  db.prepare('UPDATE chat_conversaciones SET updated_at=? WHERE id=?').run(now(), conversationId)
  audit(db, req.session.user.id, 'chat_conversaciones', conversationId, 'consulta_chatbot', out.context.intent)
  ok(res, { conversation_id: conversationId, reply: out.reply, intent: out.context.intent })
})

app.put('/api/sistema/config/:clave', requireAuth, (req, res) => {
  if (!req.session.user || req.session.user.rol !== 'admin') return err(res, 'Solo administrador puede cambiar configuración global', 403)
  const allowed = {
    chatbot_enabled: 'Habilita o deshabilita el chatbot de consultas del portal',
    chatbot_welcome: 'Mensaje inicial del chatbot',
    system_disabled_message: 'Mensaje visible cuando el sistema se inhabilita desde la ruta secreta'
  }
  const clave = String(req.params.clave || '')
  if (!allowed[clave]) return err(res, 'Parámetro no editable desde esta pantalla', 422)
  const valor = clave === 'chatbot_enabled' ? (normalizeBool(req.body.valor) ? '1' : '0') : String(req.body.valor || '').trim()
  setConfigValue(clave, valor, allowed[clave])
  audit(db, req.session.user.id, 'sistema_config', null, 'actualizar_config', `${clave}=${valor}`)
  ok(res, { message: 'Configuración actualizada', clave, valor })
})

// Sincroniza plantillas seed como PDF real en MinIO. Se reintenta para cubrir el arranque inicial de MinIO.
setTimeout(() => bootstrapBaseTemplatePdfs('arranque-1').catch(e => console.warn('No se pudo sincronizar PDFs base:', e.message)), 1500)
setTimeout(() => bootstrapBaseTemplatePdfs('arranque-2').catch(e => console.warn('No se pudo sincronizar PDFs base:', e.message)), 10000)

// Start
const PORT = process.env.PORT || 8000
app.listen(PORT, '0.0.0.0', () => {
  console.log(`\nLamb Trámites API listo en puerto ${PORT}\n`)
})
