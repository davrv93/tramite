const Database = require('better-sqlite3')
const bcrypt   = require('bcryptjs')
const path     = require('path')
const fs       = require('fs')

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'database', 'db.sqlite')

function getDb() {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true })
  return new Database(DB_PATH)
}

function setupSchema(db) {
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')

  db.exec(`
    CREATE TABLE IF NOT EXISTS usuarios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      apellidos TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      rol TEXT DEFAULT 'estudiante',
      dni TEXT,
      telefono TEXT,
      cargo TEXT,
      unidad TEXT,
      activo INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS facultades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      codigo TEXT UNIQUE,
      decano TEXT,
      activo INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS programas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      facultad_id INTEGER REFERENCES facultades(id),
      nombre TEXT NOT NULL,
      codigo TEXT UNIQUE,
      nivel TEXT DEFAULT 'pregrado',
      activo INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS estudiantes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      usuario_id INTEGER REFERENCES usuarios(id),
      programa_id INTEGER REFERENCES programas(id),
      codigo_estudiante TEXT UNIQUE,
      dni TEXT,
      telefono TEXT,
      campus TEXT DEFAULT 'Lima',
      ciclo INTEGER DEFAULT 1,
      plan TEXT,
      semestre TEXT,
      estado TEXT DEFAULT 'activo',
      username_academico TEXT,
      id_persona INTEGER,
      id_plan_programa INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categorias (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      descripcion TEXT,
      icono TEXT,
      activo INTEGER DEFAULT 1,
      orden INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS documentos_servicio (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      categoria_id INTEGER REFERENCES categorias(id),
      nombre TEXT NOT NULL,
      codigo TEXT UNIQUE,
      descripcion TEXT,
      costo REAL DEFAULT 0,
      responsable TEXT,
      dias_habiles INTEGER DEFAULT 5,
      activo INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS requisitos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      documento_servicio_id INTEGER REFERENCES documentos_servicio(id),
      nombre TEXT NOT NULL,
      descripcion TEXT,
      obligatorio INTEGER DEFAULT 1,
      tipo TEXT DEFAULT 'manual',
      activo INTEGER DEFAULT 1,
      orden INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS rutas_aprobacion (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      documento_servicio_id INTEGER REFERENCES documentos_servicio(id),
      nombre TEXT,
      descripcion TEXT,
      total_etapas INTEGER DEFAULT 1,
      aprobaciones_requeridas INTEGER DEFAULT 1,
      tiempo_respuesta_dias INTEGER DEFAULT 5,
      activo INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS etapas_ruta (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ruta_aprobacion_id INTEGER REFERENCES rutas_aprobacion(id),
      orden INTEGER,
      nombre TEXT,
      responsable TEXT,
      requiere_aprobacion INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS solicitudes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      codigo_solicitud TEXT UNIQUE,
      estudiante_id INTEGER REFERENCES estudiantes(id),
      documento_servicio_id INTEGER REFERENCES documentos_servicio(id),
      tipo_solicitud TEXT DEFAULT 'en_linea',
      estado TEXT DEFAULT 'enviada',
      prioridad TEXT DEFAULT 'media',
      campus TEXT DEFAULT 'Lima',
      monto_pagado REAL DEFAULT 0,
      estado_pago TEXT DEFAULT 'pendiente',
      metodo_pago TEXT,
      comprobante_pago TEXT,
      progreso INTEGER DEFAULT 0,
      etapa_actual INTEGER DEFAULT 1,
      fecha_estimada TEXT,
      lugar_recojo TEXT,
      comentario_general TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS historial_solicitud (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      solicitud_id INTEGER REFERENCES solicitudes(id),
      usuario_id INTEGER,
      etapa TEXT,
      responsable TEXT,
      estado_anterior TEXT,
      estado_nuevo TEXT,
      observacion TEXT,
      fecha_accion TEXT DEFAULT (datetime('now')),
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS comentarios_solicitud (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      solicitud_id INTEGER REFERENCES solicitudes(id),
      usuario_id INTEGER REFERENCES usuarios(id),
      contenido TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS adjuntos_solicitud (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      solicitud_id INTEGER REFERENCES solicitudes(id),
      requisito_id INTEGER,
      nombre_archivo TEXT,
      ruta_archivo TEXT,
      tipo_archivo TEXT,
      tamano INTEGER,
      progreso_upload INTEGER DEFAULT 100,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS plantillas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      categoria_id INTEGER,
      nombre TEXT NOT NULL,
      descripcion TEXT,
      tipo_documento TEXT,
      formato TEXT DEFAULT 'PDF',
      archivo TEXT,
      tamano_kb INTEGER DEFAULT 245,
      activo INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS instituciones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      tipo TEXT,
      pais TEXT DEFAULT 'Perú',
      ciudad TEXT,
      contacto TEXT,
      email TEXT,
      activo INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS notificaciones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      usuario_id INTEGER REFERENCES usuarios(id),
      titulo TEXT NOT NULL,
      mensaje TEXT,
      tipo TEXT DEFAULT 'info',
      leida INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
  `)

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_usuarios_email ON usuarios(email);
    CREATE INDEX IF NOT EXISTS idx_estudiantes_usuario ON estudiantes(usuario_id);
    CREATE INDEX IF NOT EXISTS idx_solicitudes_estudiante ON solicitudes(estudiante_id);
    CREATE INDEX IF NOT EXISTS idx_solicitudes_estado ON solicitudes(estado);
    CREATE INDEX IF NOT EXISTS idx_notificaciones_usuario ON notificaciones(usuario_id, leida);
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS solicitud_requisitos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      solicitud_id INTEGER NOT NULL REFERENCES solicitudes(id) ON DELETE CASCADE,
      requisito_id INTEGER NOT NULL REFERENCES requisitos(id),
      estado TEXT DEFAULT 'pendiente',
      fuente TEXT DEFAULT 'manual',
      validado_por INTEGER REFERENCES usuarios(id),
      validado_at TEXT,
      observacion TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(solicitud_id,requisito_id)
    );

    CREATE TABLE IF NOT EXISTS solicitud_etapas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      solicitud_id INTEGER NOT NULL REFERENCES solicitudes(id) ON DELETE CASCADE,
      ruta_aprobacion_id INTEGER REFERENCES rutas_aprobacion(id),
      etapa_ruta_id INTEGER REFERENCES etapas_ruta(id),
      orden INTEGER DEFAULT 1,
      nombre TEXT NOT NULL,
      responsable TEXT,
      tipo TEXT DEFAULT 'revision',
      estado TEXT DEFAULT 'pendiente',
      requiere_aprobacion INTEGER DEFAULT 1,
      requiere_firma INTEGER DEFAULT 0,
      acta_numero TEXT,
      acuerdo TEXT,
      firmado_por INTEGER REFERENCES usuarios(id),
      aprobado_por INTEGER REFERENCES usuarios(id),
      aprobado_at TEXT,
      observacion TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(solicitud_id,orden,nombre)
    );

    CREATE TABLE IF NOT EXISTS firmas_config (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      cargo TEXT NOT NULL,
      unidad TEXT,
      tipo TEXT DEFAULT 'firma',
      modo TEXT DEFAULT 'manual',
      orden INTEGER DEFAULT 1,
      activo INTEGER DEFAULT 1,
      sello_texto TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS firmas_solicitud (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      solicitud_id INTEGER NOT NULL REFERENCES solicitudes(id) ON DELETE CASCADE,
      etapa_id INTEGER REFERENCES solicitud_etapas(id),
      firmante_id INTEGER REFERENCES firmas_config(id),
      usuario_id INTEGER REFERENCES usuarios(id),
      tipo TEXT DEFAULT 'firma',
      modo TEXT DEFAULT 'manual',
      codigo_verificacion TEXT,
      sello_texto TEXT,
      observacion TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(solicitud_id,etapa_id,firmante_id,tipo)
    );

    CREATE TABLE IF NOT EXISTS auditoria_eventos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      usuario_id INTEGER REFERENCES usuarios(id),
      entidad TEXT NOT NULL,
      entidad_id INTEGER,
      accion TEXT NOT NULL,
      detalle TEXT,
      ip TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sistema_config (
      clave TEXT PRIMARY KEY,
      valor TEXT,
      descripcion TEXT,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS chat_conversaciones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      usuario_id INTEGER REFERENCES usuarios(id),
      titulo TEXT DEFAULT 'Consulta asistente',
      canal TEXT DEFAULT 'web',
      estado TEXT DEFAULT 'abierta',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS chat_mensajes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversacion_id INTEGER REFERENCES chat_conversaciones(id) ON DELETE CASCADE,
      usuario_id INTEGER REFERENCES usuarios(id),
      rol TEXT NOT NULL,
      contenido TEXT NOT NULL,
      intencion TEXT,
      contexto_json TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS catalogo_archivos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entidad_tipo TEXT NOT NULL DEFAULT 'documento',
      entidad_id INTEGER NOT NULL,
      nombre_archivo TEXT NOT NULL,
      descripcion TEXT,
      tipo_archivo TEXT,
      tamano INTEGER DEFAULT 0,
      storage_provider TEXT DEFAULT 'local',
      bucket TEXT,
      object_key TEXT,
      checksum TEXT,
      activo INTEGER DEFAULT 1,
      uploaded_by INTEGER REFERENCES usuarios(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_sol_req_solicitud ON solicitud_requisitos(solicitud_id);
    CREATE INDEX IF NOT EXISTS idx_sol_etapas_solicitud ON solicitud_etapas(solicitud_id,orden);
    CREATE INDEX IF NOT EXISTS idx_firmas_solicitud ON firmas_solicitud(solicitud_id);
    CREATE INDEX IF NOT EXISTS idx_auditoria_fecha ON auditoria_eventos(created_at);
    CREATE INDEX IF NOT EXISTS idx_chat_conversaciones_usuario ON chat_conversaciones(usuario_id, updated_at);
    CREATE INDEX IF NOT EXISTS idx_chat_mensajes_conversacion ON chat_mensajes(conversacion_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_catalogo_archivos_entidad ON catalogo_archivos(entidad_tipo, entidad_id, activo);
  `)

  ensureColumn(db, 'adjuntos_solicitud', 'storage_provider', "TEXT DEFAULT 'local'")
  ensureColumn(db, 'adjuntos_solicitud', 'bucket', 'TEXT')
  ensureColumn(db, 'adjuntos_solicitud', 'object_key', 'TEXT')
  ensureColumn(db, 'adjuntos_solicitud', 'checksum', 'TEXT')
  ensureColumn(db, 'adjuntos_solicitud', 'estado_validacion', "TEXT DEFAULT 'pendiente'")
  ensureColumn(db, 'adjuntos_solicitud', 'categoria_adjunto', "TEXT DEFAULT 'requisito'")
  ensureColumn(db, 'adjuntos_solicitud', 'comentario_id', 'INTEGER')
  ensureColumn(db, 'adjuntos_solicitud', 'visible_para_alumno', 'INTEGER DEFAULT 1')
  ensureColumn(db, 'etapas_ruta', 'tipo', "TEXT DEFAULT 'revision'")
  ensureColumn(db, 'etapas_ruta', 'requiere_firma', 'INTEGER DEFAULT 0')
  ensureColumn(db, 'plantillas', 'contenido', 'TEXT')
  ensureColumn(db, 'plantillas', 'storage_provider', "TEXT DEFAULT 'local'")
  ensureColumn(db, 'plantillas', 'bucket', 'TEXT')
  ensureColumn(db, 'plantillas', 'object_key', 'TEXT')
  ensureColumn(db, 'plantillas', 'tipo_archivo', 'TEXT')
  ensureColumn(db, 'plantillas', 'checksum', 'TEXT')
  ensureColumn(db, 'firmas_config', 'plantilla_demo', 'TEXT')
  ensureColumn(db, 'firmas_config', 'demo_firma', 'INTEGER DEFAULT 1')
  ensureColumn(db, 'firmas_config', 'firma_imagen_nombre', 'TEXT')
  ensureColumn(db, 'firmas_config', 'firma_imagen_tipo', 'TEXT')
  ensureColumn(db, 'firmas_config', 'firma_imagen_storage_provider', 'TEXT')
  ensureColumn(db, 'firmas_config', 'firma_imagen_bucket', 'TEXT')
  ensureColumn(db, 'firmas_config', 'firma_imagen_object_key', 'TEXT')
  ensureColumn(db, 'firmas_config', 'firma_imagen_checksum', 'TEXT')
  ensureColumn(db, 'firmas_config', 'sello_imagen_nombre', 'TEXT')
  ensureColumn(db, 'firmas_config', 'sello_imagen_tipo', 'TEXT')
  ensureColumn(db, 'firmas_config', 'sello_imagen_storage_provider', 'TEXT')
  ensureColumn(db, 'firmas_config', 'sello_imagen_bucket', 'TEXT')
  ensureColumn(db, 'firmas_config', 'sello_imagen_object_key', 'TEXT')
  ensureColumn(db, 'firmas_config', 'sello_imagen_checksum', 'TEXT')
  ensureColumn(db, 'solicitudes', 'activo', 'INTEGER DEFAULT 1')
  ensureColumn(db, 'solicitudes', 'datos_json', 'TEXT')
  ensureColumn(db, 'solicitudes', 'tipo_tramite_academico', 'TEXT')
  ensureColumn(db, 'solicitudes', 'sync_estado', "TEXT DEFAULT 'pendiente'")
  ensureColumn(db, 'estudiantes', 'id_persona', 'INTEGER')
  ensureColumn(db, 'estudiantes', 'id_plan_programa', 'INTEGER')
  ensureColumn(db, 'estudiantes', 'username_academico', 'TEXT')
  ensureColumn(db, 'estudiantes', 'created_at', 'TEXT')
  db.prepare("UPDATE estudiantes SET created_at = COALESCE(created_at, datetime('now')) WHERE created_at IS NULL OR created_at = ''").run()
  ensureColumn(db, 'estudiantes', 'updated_at', 'TEXT')
  db.prepare("UPDATE estudiantes SET updated_at = COALESCE(updated_at, datetime('now')) WHERE updated_at IS NULL OR updated_at = ''").run()
  ensureColumn(db, 'usuarios', 'external_auth_provider', 'TEXT')
  ensureColumn(db, 'usuarios', 'external_username', 'TEXT')
  ensureColumn(db, 'usuarios', 'external_payload_json', 'TEXT')
  ensureColumn(db, 'rutas_aprobacion', 'version', 'INTEGER DEFAULT 1')
  ensureColumn(db, 'rutas_aprobacion', 'parent_route_id', 'INTEGER')
  ensureColumn(db, 'rutas_aprobacion', 'replaced_by_id', 'INTEGER')

  db.exec(`
    CREATE TABLE IF NOT EXISTS documentos_emitidos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      solicitud_id INTEGER NOT NULL REFERENCES solicitudes(id) ON DELETE CASCADE,
      plantilla_id INTEGER REFERENCES plantillas(id),
      nombre_archivo TEXT NOT NULL,
      formato TEXT DEFAULT 'HTML',
      tipo_archivo TEXT DEFAULT 'text/html',
      tamano INTEGER DEFAULT 0,
      storage_provider TEXT DEFAULT 'local',
      bucket TEXT,
      object_key TEXT,
      checksum TEXT,
      codigo_verificacion TEXT,
      generado_por INTEGER REFERENCES usuarios(id),
      activo INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS download_tokens (
      token TEXT PRIMARY KEY,
      entidad_tipo TEXT NOT NULL,
      entidad_id INTEGER NOT NULL,
      usuario_id INTEGER REFERENCES usuarios(id),
      expires_at TEXT NOT NULL,
      usado INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_documentos_emitidos_solicitud ON documentos_emitidos(solicitud_id, activo);
    CREATE INDEX IF NOT EXISTS idx_download_tokens_entidad ON download_tokens(entidad_tipo, entidad_id, expires_at);
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      token TEXT PRIMARY KEY,
      usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
      expires_at TEXT NOT NULL,
      usado INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_password_reset_usuario ON password_reset_tokens(usuario_id, expires_at);

    CREATE TABLE IF NOT EXISTS auth_revoked_tokens (
      jti TEXT PRIMARY KEY,
      usuario_id INTEGER REFERENCES usuarios(id),
      expires_at TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );


    CREATE INDEX IF NOT EXISTS idx_auth_revoked_expires ON auth_revoked_tokens(expires_at);

    -- Tablas espejo académicas para demostrar integración con Oracle DAVID/MOISES sin tocar el esquema real.
    CREATE TABLE IF NOT EXISTS acad_programa_estudio (
      id_programa_estudio INTEGER PRIMARY KEY,
      nombre TEXT NOT NULL,
      nombre_corto TEXT,
      codigo TEXT UNIQUE,
      estado TEXT DEFAULT '1'
    );
    CREATE TABLE IF NOT EXISTS acad_plan_programa (
      id_plan_programa INTEGER PRIMARY KEY,
      id_plan INTEGER,
      id_programa_estudio INTEGER,
      total_creditos INTEGER DEFAULT 0,
      estado TEXT DEFAULT '1'
    );
    CREATE TABLE IF NOT EXISTS acad_curso (
      id_curso INTEGER PRIMARY KEY,
      nombre TEXT NOT NULL,
      codigo TEXT,
      estado TEXT DEFAULT '1'
    );
    CREATE TABLE IF NOT EXISTS acad_curso_detalle (
      id_curso_detalle INTEGER PRIMARY KEY,
      id_curso INTEGER,
      credito INTEGER DEFAULT 0,
      hp INTEGER DEFAULT 0,
      ht INTEGER DEFAULT 0,
      hnp INTEGER DEFAULT 0,
      codigo TEXT,
      estado TEXT DEFAULT '1'
    );
    CREATE TABLE IF NOT EXISTS acad_plan_curso (
      id_plan_curso INTEGER PRIMARY KEY,
      id_plan INTEGER,
      id_curso_detalle INTEGER,
      ciclo INTEGER,
      codigo TEXT,
      estado TEXT DEFAULT '1'
    );
    CREATE TABLE IF NOT EXISTS acad_carga_curso (
      id_carga_curso INTEGER PRIMARY KEY,
      id_semestre_programa INTEGER,
      id_curso_modo INTEGER,
      id_curso_detalle INTEGER,
      grupo TEXT,
      estado_curso TEXT DEFAULT '1',
      codigo TEXT UNIQUE,
      cerrado TEXT DEFAULT 'N',
      disponible TEXT DEFAULT '1'
    );
    CREATE TABLE IF NOT EXISTS persona (
      id_persona INTEGER PRIMARY KEY,
      nombre TEXT,
      paterno TEXT,
      materno TEXT,
      codigo TEXT
    );
    CREATE TABLE IF NOT EXISTS persona_natural (
      id_persona INTEGER PRIMARY KEY,
      num_documento TEXT,
      correo TEXT,
      correo_inst TEXT,
      celular TEXT
    );
    CREATE TABLE IF NOT EXISTS acad_curso_alumno (
      id_curso_alumno INTEGER PRIMARY KEY AUTOINCREMENT,
      id_persona INTEGER NOT NULL,
      estudiante_id INTEGER REFERENCES estudiantes(id),
      id_plan_programa INTEGER,
      id_carga_curso INTEGER,
      id_curso_detalle INTEGER,
      id_tipo_tramite INTEGER DEFAULT 1,
      id_tipo_condicion INTEGER DEFAULT 1,
      id_plan_curso INTEGER,
      promedio INTEGER DEFAULT 0,
      codigo TEXT,
      estado TEXT DEFAULT '1',
      fecha_fin_curso TEXT,
      observacion TEXT,
      solicitud_retiro_id INTEGER REFERENCES solicitudes(id),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS solicitud_cursos_retiro (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      solicitud_id INTEGER NOT NULL REFERENCES solicitudes(id) ON DELETE CASCADE,
      id_curso_alumno INTEGER NOT NULL,
      id_carga_curso INTEGER,
      id_curso_detalle INTEGER,
      id_plan_curso INTEGER,
      curso_nombre TEXT,
      curso_codigo TEXT,
      creditos INTEGER DEFAULT 0,
      estado_anterior TEXT,
      estado_nuevo TEXT,
      procesado INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS oracle_sync_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      solicitud_id INTEGER REFERENCES solicitudes(id),
      entidad TEXT NOT NULL,
      accion TEXT NOT NULL,
      estado TEXT DEFAULT 'pendiente',
      payload_json TEXT,
      sql_preview TEXT,
      resultado TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      processed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_acad_curso_alumno_estudiante ON acad_curso_alumno(estudiante_id,estado);
    CREATE INDEX IF NOT EXISTS idx_solicitud_cursos_retiro_sol ON solicitud_cursos_retiro(solicitud_id);
    CREATE INDEX IF NOT EXISTS idx_oracle_sync_sol ON oracle_sync_jobs(solicitud_id,estado);

    -- Alumno natural espejo, útil para cruzar ACAD_CURSO_ALUMNO.ID_PERSONA con el sistema académico.
    CREATE TABLE IF NOT EXISTS persona_natural_alumno (
      id_persona INTEGER PRIMARY KEY,
      codigo_estudiante TEXT,
      id_plan_programa INTEGER,
      estado TEXT DEFAULT '1',
      last_sync_at TEXT,
      sync_source TEXT,
      external_payload_json TEXT
    );

    -- Historial de sincronizaciones entrantes/salientes con el sistema académico externo.
    CREATE TABLE IF NOT EXISTS academic_sync_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      estudiante_id INTEGER REFERENCES estudiantes(id),
      usuario_id INTEGER REFERENCES usuarios(id),
      tipo TEXT NOT NULL,
      origen TEXT NOT NULL,
      estado TEXT DEFAULT 'pendiente',
      request_json TEXT,
      response_json TEXT,
      error TEXT,
      total_cursos INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      finished_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_academic_sync_runs_est ON academic_sync_runs(estudiante_id,created_at);

  `)

  const add = (table, column, definition) => { try { ensureColumn(db, table, column, definition) } catch (_) {} }
  ;['acad_programa_estudio','acad_plan_programa','acad_curso','acad_curso_detalle','acad_plan_curso','acad_carga_curso','persona','persona_natural','acad_curso_alumno'].forEach(t => {
    add(t, 'last_sync_at', 'TEXT')
    add(t, 'sync_source', 'TEXT')
    add(t, 'external_payload_json', 'TEXT')
    add(t, 'external_hash', 'TEXT')
  })
  add('acad_curso_alumno', 'id_horario_practica', 'INTEGER')
  add('acad_curso_alumno', 'logro', 'TEXT')
  add('acad_curso_alumno', 'alcanzado', "TEXT DEFAULT 'N'")
  add('acad_curso_alumno', 'access_token', 'TEXT')
  add('acad_carga_curso', 'id_tipo_ev', 'INTEGER')
  add('acad_carga_curso', 'horas_lectivas', 'INTEGER DEFAULT 0')
  add('acad_carga_curso', 'cupo', 'INTEGER DEFAULT 0')
  add('acad_carga_curso', 'factor', 'INTEGER DEFAULT 0')
  add('acad_carga_curso', 'firmo_acta', "TEXT DEFAULT 'N'")
  add('acad_carga_curso', 'acuerdo', 'INTEGER')
  add('acad_carga_curso', 'fecha_cierre', 'TEXT')
  add('acad_plan_curso', 'id_tipo_curso', 'INTEGER')
  add('acad_plan_curso', 'id_plan_curso_electivo', 'INTEGER')
  add('acad_plan_curso', 'htp', 'INTEGER DEFAULT 0')
  add('acad_plan_curso', 'htv', 'INTEGER DEFAULT 0')
  add('acad_plan_curso', 'hpp', 'INTEGER DEFAULT 0')
  add('acad_plan_curso', 'hpv', 'INTEGER DEFAULT 0')
}


function ensureColumn(db, table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name)
  if (!cols.includes(column)) {
    const def = String(definition || '').trim()
    try {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`)
    } catch (e) {
      // SQLite no permite ADD COLUMN con DEFAULT no constante, por ejemplo
      // DEFAULT (datetime('now')) o CURRENT_TIMESTAMP. En esos casos agregamos
      // la columna sin default y luego la migracion que llamo a ensureColumn
      // se encarga de rellenar los valores existentes.
      if (/Cannot add a column with non-constant default/i.test(e.message)) {
        const cleaned = def
          .replace(/\s+DEFAULT\s*\([^)]*\)/ig, '')
          .replace(/\s+DEFAULT\s+CURRENT_TIMESTAMP/ig, '')
          .replace(/\s+DEFAULT\s+CURRENT_DATE/ig, '')
          .replace(/\s+DEFAULT\s+CURRENT_TIME/ig, '')
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${cleaned || 'TEXT'}`)
      } else {
        throw e
      }
    }
  }
}

function audit(db, usuarioId, entidad, entidadId, accion, detalle) {
  db.prepare('INSERT INTO auditoria_eventos (usuario_id,entidad,entidad_id,accion,detalle,created_at) VALUES (?,?,?,?,?,?)')
    .run(usuarioId || null, entidad, entidadId || null, accion, detalle || null, new Date().toISOString())
}

function seedData(db) {
  const count = db.prepare('SELECT COUNT(*) as c FROM usuarios').get().c
  if (count > 0) {
    seedOperationalConfig(db)
    console.log(`✓ DB ya tiene datos (${count} usuarios)`)
    return
  }
  console.log('▶ Cargando datos UPeU Lima...')

  const hash = (p) => bcrypt.hashSync(p, 10)
  const now  = new Date().toISOString()

  // Usuarios
  const insUser = db.prepare(`INSERT INTO usuarios (nombre,apellidos,email,password,rol,dni,telefono,cargo,unidad) VALUES (?,?,?,?,?,?,?,?,?)`)
  insUser.run('Abel Fernando','Sangama Oñate',   'abel.sangama@upeu.edu.pe',    hash('admin123'), 'admin',      '72345678','987654321','Administrador del Sistema','DTI')
  insUser.run('Nicolle',      'Esquivel Lévano', 'nicolle.esquivel@upeu.edu.pe',hash('sec123'),   'secretaria', '45678901','956789012','Secretaria General','Secretaría General')
  insUser.run('Jorge Luis',   'Quispe Mamani',   'jorge.quispe@upeu.edu.pe',    hash('est123'),   'estudiante', '72345679','987654321',null,null)
  insUser.run('Maria Fernanda','Flores Huanca',  'maria.flores@upeu.edu.pe',    hash('est123'),   'estudiante', '61234567','978654321',null,null)
  insUser.run('Juan Carlos',  'Mendoza Silva',   'juan.mendoza@upeu.edu.pe',    hash('est123'),   'estudiante', '73456789','976543210',null,null)
  insUser.run('Diego Alejandro','Rodríguez Sánchez','diego.rodriguez@upeu.edu.pe',hash('est123'),'estudiante', '74567890','975432109',null,null)
  insUser.run('Ana Lucía',    'Torres Valdivia', 'ana.torres@upeu.edu.pe',      hash('est123'),   'estudiante', '75678901','974321098',null,null)
  insUser.run('Carlos Eduardo','Perez Vasquez',  'carlos.perez@upeu.edu.pe',    hash('est123'),   'estudiante', '76789012','973210987',null,null)
  insUser.run('Elena Patricia','Torres Cama', 'elena.torres@upeu.edu.pe', hash('sec123'), 'secretaria', '71234567','965111222','Analista de Finanzas','Finanzas')
  insUser.run('Renato','Vargas Medina', 'renato.vargas@upeu.edu.pe', hash('sec123'), 'secretaria', '72345999','965222333','Registro Académico','Registro Académico')
  insUser.run('Ruth Noemí','Salazar Paredes', 'ruth.salazar@upeu.edu.pe', hash('admin123'), 'admin', '71234987','965333444','Coordinadora de Trámites','Secretaría General')
  insUser.run('Luis Alberto','Poma Chambi', 'luis.poma@upeu.edu.pe', hash('est123'), 'estudiante', '71234888','965444555',null,null)
  insUser.run('Karla','Rojas Montalvo', 'karla.rojas@upeu.edu.pe', hash('est123'), 'estudiante', '71234777','965555666',null,null)

  // Facultades UPeU Lima
  const insFac = db.prepare('INSERT INTO facultades (nombre,codigo,decano) VALUES (?,?,?)')
  insFac.run('Facultad de Ingeniería y Arquitectura','FIA','Dr. Roberto Matos Huanca')
  insFac.run('Facultad de Ciencias Empresariales','FCE','Dr. Samuel Apaza Tarqui')
  insFac.run('Facultad de Ciencias de la Salud','FCS','Dra. Ana Turpo Chaparro')
  insFac.run('Facultad de Ciencias Humanas y Educación','FCHE','Dr. Pedro Yana Salluca')
  insFac.run('Facultad de Teología','FT','Dr. Juan Quezada Poma')

  // Programas
  const insProg = db.prepare('INSERT INTO programas (facultad_id,nombre,codigo,nivel) VALUES (?,?,?,?)')
  insProg.run(1,'Ingeniería de Sistemas','IS','pregrado')
  insProg.run(1,'Ingeniería Civil','IC','pregrado')
  insProg.run(1,'Ingeniería Ambiental','IA','pregrado')
  insProg.run(1,'Arquitectura','ARQ','pregrado')
  insProg.run(2,'Administración','ADM','pregrado')
  insProg.run(2,'Contabilidad y Finanzas','CONT','pregrado')
  insProg.run(2,'Marketing y Negocios Internacionales','MKT','pregrado')
  insProg.run(3,'Enfermería','ENF','pregrado')
  insProg.run(3,'Psicología','PSI','pregrado')
  insProg.run(4,'Educación - Inicial','EDU-I','pregrado')
  insProg.run(5,'Teología','TEO','pregrado')

  // Estudiantes
  const insEst = db.prepare(`INSERT INTO estudiantes (usuario_id,programa_id,codigo_estudiante,dni,telefono,campus,ciclo,plan,semestre,estado) VALUES (?,?,?,?,?,?,?,?,?,?)`)
  insEst.run(3,1,'2021728392','72345679','987654321','Lima',    6,'2021-1','2026-1','activo')
  insEst.run(4,5,'2022134521','61234567','978654321','Lima',    4,'2022-1','2026-1','activo')
  insEst.run(5,1,'20182054',  '73456789','976543210','Lima',    8,'2018-1','2026-1','activo')
  insEst.run(6,1,'20182010',  '74567890','975432109','Lima',    8,'2018-1','2026-1','activo')
  insEst.run(7,8,'2023045678','75678901','974321098','Lima',    3,'2023-1','2026-1','activo')
  insEst.run(8,2,'2020389012','76789012','973210987','Juliaca', 7,'2020-1','2026-1','activo')
  insEst.run(3,6,'2024012345','77890123','972109876','Lima',    2,'2024-1','2026-1','activo')
  insEst.run(12,9,'2023123456','71234888','965444555','Lima',    5,'2023-1','2026-1','activo')
  insEst.run(13,4,'2022456789','71234777','965555666','Tarapoto',4,'2022-1','2026-1','activo')

  // Categorías
  const insCat = db.prepare('INSERT INTO categorias (nombre,descripcion,icono,orden) VALUES (?,?,?,?)')
  insCat.run('Certificados','Documentos oficiales que certifican información académica','award',1)
  insCat.run('Constancias','Documentos que dan fe de un hecho o situación','file-text',2)
  insCat.run('Diplomas','Títulos y grados académicos otorgados','bookmark',3)
  insCat.run('Trámites Especiales','Procedimientos académicos y administrativos','settings',4)

  // Documentos servicio
  const insDoc = db.prepare('INSERT INTO documentos_servicio (categoria_id,nombre,codigo,descripcion,costo,responsable,dias_habiles) VALUES (?,?,?,?,?,?,?)')
  insDoc.run(1,'Certificado de Estudios',       'OE-0001','Certifica los estudios realizados',               25,'Secretaria General',5)
  insDoc.run(1,'Certificado de Notas Oficial',  'OE-0002','Certifica las notas obtenidas',                   30,'Registro Académico',3)
  insDoc.run(1,'Certificado de Bachiller',       'OE-0003','Certifica el grado de bachiller',                 45,'Secretaria General',10)
  insDoc.run(1,'Certificado de Licenciatura',    'OE-0004','Certifica el título de licenciado',               55,'Rectorado',15)
  insDoc.run(2,'Constancia de Matrícula',        'OC-0001','Acredita la matrícula vigente',                   15,'Registro Académico',2)
  insDoc.run(2,'Constancia de Egresado',         'OC-0002','Acredita la condición de egresado',               30,'Secretaria General',3)
  insDoc.run(2,'Constancia de No Adeudo',        'OC-0003','Certifica que no tiene deudas pendientes',        10,'Tesorería',1)
  insDoc.run(2,'Constancia de Modalidad',        'OC-0004','Constancia sobre modalidad de estudios',          20,'Secretaria General',3)
  insDoc.run(3,'Diploma de Bachiller',           'OD-0001','Diploma oficial del grado de bachiller',         120,'Rectorado',30)
  insDoc.run(3,'Diploma de Licenciatura',        'OD-0002','Diploma oficial del título de licenciado',       150,'Rectorado',45)
  insDoc.run(4,'Record Académico',               'OE-T001','Historial académico completo del estudiante',    35,'Registro Académico',5)
  insDoc.run(4,'Traslado Externo',               'OE-T002','Solicitud de traslado a otra institución',       80,'Vicerrectorado',20)

  // Requisitos
  const insReq = db.prepare('INSERT INTO requisitos (documento_servicio_id,nombre,descripcion,obligatorio,tipo,orden) VALUES (?,?,?,?,?,?)')
  insReq.run(1,'Comprobante de Pago','Comprobante del pago del trámite',1,'manual',1)
  insReq.run(1,'Constancia de no Adeudo','Emitida por Tesorería',1,'automatico',2)
  insReq.run(1,'DNI o Carnet de Extranjería','Documento de identidad vigente',0,'manual',3)
  insReq.run(5,'DNI o Documento de Identidad','Copia del DNI vigente',1,'manual',1)
  insReq.run(5,'Historial Académico','Constancia de notas completo',0,'automatico',2)
  insReq.run(5,'Constancia de No Adeudo','Emitida por Tesorería',0,'automatico',3)
  insReq.run(2,'Comprobante de Pago','Voucher de pago en tesorería o yape',1,'manual',1)
  insReq.run(2,'Fotografía tamaño carnet','Fondo blanco, ropa formal',0,'manual',2)
  insReq.run(3,'Comprobante de Pago','Pago por derecho de emisión de bachiller',1,'manual',1)
  insReq.run(3,'Constancia de Egresado','Validación automática de condición de egreso',1,'automatico',2)
  insReq.run(3,'Constancia de No Adeudo','Validación automática de deudas pendientes',1,'automatico',3)
  insReq.run(6,'Comprobante de Pago','Pago por derecho de constancia',1,'manual',1)
  insReq.run(6,'DNI vigente','Documento de identidad del solicitante',1,'manual',2)
  insReq.run(7,'Solicitud simple','Documento dirigido a Tesorería',0,'manual',1)
  insReq.run(8,'Comprobante de Pago','Pago por constancia de modalidad',1,'manual',1)
  insReq.run(9,'Comprobante de Pago','Pago por emisión de diploma',1,'manual',1)
  insReq.run(9,'Fotografía formal','Fotografía reciente en fondo blanco',1,'manual',2)
  insReq.run(9,'Resolución de grado','Resolución registrada en Secretaría General',1,'automatico',3)
  insReq.run(10,'Comprobante de Pago','Pago por emisión de diploma de licenciatura',1,'manual',1)
  insReq.run(11,'Comprobante de Pago','Pago por record académico',1,'manual',1)
  insReq.run(11,'Validación de matrícula histórica','Revisión automática del expediente',0,'automatico',2)
  insReq.run(12,'Carta de aceptación','Carta de aceptación de institución receptora',1,'manual',1)
  insReq.run(12,'Sílabos fedateados','Sílabos de cursos aprobados',1,'manual',2)

  // Rutas
  const insRuta = db.prepare('INSERT INTO rutas_aprobacion (documento_servicio_id,nombre,descripcion,total_etapas,aprobaciones_requeridas,tiempo_respuesta_dias) VALUES (?,?,?,?,?,?)')
  insRuta.run(1,'Ruta Certificados Académicos','Flujo para emisión de certificados académicos',5,2,10)
  insRuta.run(5,'Ruta Constancias Simples','Flujo simplificado para constancias',3,1,3)
  insRuta.run(3,'Ruta Grados Bachiller','Validación de egreso, no adeudo y aprobación académica',5,3,15)
  insRuta.run(9,'Ruta Diplomas','Flujo de impresión, firma y entrega de diploma',6,3,30)
  insRuta.run(11,'Ruta Record Académico','Emisión de historial académico completo',4,2,7)
  insRuta.run(12,'Ruta Traslado Externo','Evaluación académica y autorización de traslado',5,3,20)

  const insEtapa = db.prepare('INSERT INTO etapas_ruta (ruta_aprobacion_id,orden,nombre,responsable,requiere_aprobacion) VALUES (?,?,?,?,?)')
  insEtapa.run(1,1,'Recepción','Secretaría',0)
  insEtapa.run(1,2,'Validación','Registro Académico',1)
  insEtapa.run(1,3,'Revisión','Secretaría General',1)
  insEtapa.run(1,4,'Firma','Decano',1)
  insEtapa.run(1,5,'Entrega','Secretaría',0)
  insEtapa.run(2,1,'Recepción','Secretaría',0)
  insEtapa.run(2,2,'Validación','Registro Académico',1)
  insEtapa.run(2,3,'Entrega','Secretaría',0)
  insEtapa.run(3,1,'Recepción','Secretaría General',0)
  insEtapa.run(3,2,'No adeudo','Finanzas',1)
  insEtapa.run(3,3,'Validación académica','Registro Académico',1)
  insEtapa.run(3,4,'Firma','Decanato',1)
  insEtapa.run(3,5,'Entrega','Secretaría General',0)
  insEtapa.run(4,1,'Recepción','Secretaría General',0)
  insEtapa.run(4,2,'Validación de grado','Registro Académico',1)
  insEtapa.run(4,3,'Impresión','Secretaría General',0)
  insEtapa.run(4,4,'Firma','Rectorado',1)
  insEtapa.run(4,5,'Registro','Archivo Central',1)
  insEtapa.run(4,6,'Entrega','Mesa de partes',0)
  insEtapa.run(5,1,'Recepción','Registro Académico',0)
  insEtapa.run(5,2,'Consolidación','Registro Académico',1)
  insEtapa.run(5,3,'Firma','Secretaría General',1)
  insEtapa.run(5,4,'Entrega','Portal virtual',0)
  insEtapa.run(6,1,'Recepción','Mesa de partes',0)
  insEtapa.run(6,2,'Revisión curricular','Escuela Profesional',1)
  insEtapa.run(6,3,'Aprobación','Decanato',1)
  insEtapa.run(6,4,'Resolución','Vicerrectorado Académico',1)
  insEtapa.run(6,5,'Entrega','Secretaría General',0)

  // Solicitudes de ejemplo
  const insSol = db.prepare(`INSERT INTO solicitudes
    (codigo_solicitud,estudiante_id,documento_servicio_id,tipo_solicitud,estado,prioridad,campus,
     monto_pagado,estado_pago,metodo_pago,progreso,etapa_actual,fecha_estimada,lugar_recojo,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
  const d = (days) => new Date(Date.now() + days*86400000).toISOString().split('T')[0]
  const ago = (days) => new Date(Date.now() - days*86400000).toISOString()

  insSol.run('REQ-2024-1001',1,2,'presencial','aprobada',  'urgente','Juliaca',30,'pagado','online',30,2,d(11),'Oficina Juliaca', ago(30),ago(1))
  insSol.run('REQ-2024-1002',2,5,'presencial','en_revision','alta',   'Lima',  15,'pagado','boleta',60,2,d(13),'Oficina Central', ago(28),ago(2))
  insSol.run('REQ-2024-1003',3,5,'en_linea',  'en_proceso', 'baja',   'Lima',  15,'pagado','yape',  20,1,d(16),'Virtual',         ago(25),ago(3))
  insSol.run('REQ-2024-1004',4,9,'en_linea',  'en_revision','media',  'Tarapoto',120,'pagado','online',75,3,d(21),'Oficina Tarapoto',ago(20),ago(1))
  insSol.run('REQ-2024-1005',5,9,'en_linea',  'en_revision','alta',   'Tarapoto',120,'pagado','online',75,3,d(19),'Oficina Tarapoto',ago(18),ago(2))
  insSol.run('REQ-2024-1006',6,9,'en_linea',  'en_proceso', 'urgente','Tarapoto',120,'pagado','online',75,3,d(6),'Oficina Tarapoto', ago(15),ago(0))
  insSol.run('REQ-2024-1007',7,9,'en_linea',  'en_revision','alta',   'Tarapoto',120,'pagado','online',75,3,d(16),'Oficina Tarapoto',ago(12),ago(1))
  insSol.run('SOL-2024-1246',1,1,'presencial','en_proceso', 'alta',   'Lima',  25,'pagado','boleta',30,2,d(9),'Oficina Central',  ago(10),ago(0))
  insSol.run('REQ-2024-1009',1,2,'en_linea',  'emitida',    'media',  'Lima',  30,'pagado','online',100,5,d(1),'Virtual',          ago(8),ago(0))
  insSol.run('REQ-2024-1010',2,6,'en_linea',  'enviada',    'baja',   'Lima',  0,'pendiente',null,  5,1,d(19),'Oficina Central',  ago(2),ago(0))
  insSol.run('REQ-2024-1011',3,2,'presencial','aprobada',   'media',  'Juliaca',30,'pagado','boleta',85,4,d(3),'Oficina Juliaca',  ago(5),ago(0))
  insSol.run('REQ-2025-1012',8,3,'en_linea','en_revision','urgente','Lima',45,'validando','yape',45,2,d(4),'Virtual',ago(4),ago(0))
  insSol.run('REQ-2025-1013',9,11,'en_linea','enviada','media','Tarapoto',0,'pendiente',null,5,1,d(7),'Virtual',ago(1.5),ago(0))
  insSol.run('REQ-2025-1014',2,7,'presencial','emitida','baja','Lima',10,'pagado','boleta',100,3,d(-1),'Tesorería',ago(14),ago(1))
  insSol.run('REQ-2025-1015',5,12,'presencial','rechazada','alta','Lima',80,'pagado','online',35,2,d(12),'Mesa de partes',ago(7),ago(2))
  insSol.run('REQ-2025-1016',1,9,'en_linea','en_revision','urgente','Lima',120,'pendiente',null,55,3,d(2),'Oficina Central',ago(3),ago(0))
  insSol.run('REQ-2025-1017',4,6,'en_linea','aprobada','media','Lima',30,'pagado','online',80,3,d(2),'Virtual',ago(6),ago(0))
  insSol.run('REQ-2025-1018',9,8,'en_linea','en_proceso','media','Tarapoto',20,'pagado','qr',40,2,d(5),'Virtual',ago(2),ago(0))
  insSol.run('REQ-2025-1019',8,10,'presencial','enviada','alta','Lima',150,'pendiente',null,5,1,d(45),'Rectorado',ago(0.5),ago(0))

  // Historial de SOL-2024-1246
  const insHist = db.prepare('INSERT INTO historial_solicitud (solicitud_id,usuario_id,etapa,responsable,estado_anterior,estado_nuevo,observacion,fecha_accion) VALUES (?,?,?,?,?,?,?,?)')
  insHist.run(8,1,'Registrar trámite','Sistema',null,'enviada','Solicitud registrada automáticamente', ago(10))
  insHist.run(8,2,'Validación de requisitos','Secretaria General','enviada','en_proceso','Documentos verificados', ago(9))

  // Comentarios
  db.prepare('INSERT INTO comentarios_solicitud (solicitud_id,usuario_id,contenido,created_at) VALUES (?,?,?,?)')
    .run(8, 2, 'Solicitud urgente para tramitar', ago(1))

  const insAdj = db.prepare('INSERT INTO adjuntos_solicitud (solicitud_id,requisito_id,nombre_archivo,ruta_archivo,tipo_archivo,tamano,progreso_upload,created_at) VALUES (?,?,?,?,?,?,?,?)')
  insAdj.run(8,1,'voucher_certificado_estudios.pdf','/uploads/SOL-2024-1246/voucher_certificado_estudios.pdf','application/pdf',230400,100,ago(10))
  insAdj.run(8,3,'dni_jorge_quispe.pdf','/uploads/SOL-2024-1246/dni_jorge_quispe.pdf','application/pdf',180200,100,ago(10))
  insAdj.run(12,9,'voucher_bachiller_yape.pdf','/uploads/REQ-2025-1012/voucher_bachiller_yape.pdf','application/pdf',245120,100,ago(4))
  insAdj.run(16,17,'voucher_diploma.pdf','/uploads/REQ-2025-1016/voucher_diploma.pdf','application/pdf',310200,100,ago(3))

  // Plantillas
  const insPlt = db.prepare('INSERT INTO plantillas (categoria_id,nombre,descripcion,tipo_documento,formato,tamano_kb) VALUES (?,?,?,?,?,?)')
  insPlt.run(1,'Certificado de Estudios',  'Plantilla oficial para certificados académicos','Certificado','PDF',245)
  insPlt.run(2,'Constancia de Matrícula',  'Documento de constancia de estudios vigente',  'Constancia', 'PDF',245)
  insPlt.run(3,'Diploma de Bachiller',     'Plantilla oficial para diplomas de grado',      'Diploma',    'PDF',512)
  insPlt.run(4,'Record Académico',         'Historial académico completo del estudiante',   'Record',     'PDF',180)
  insPlt.run(1,'Certificado de Notas Oficial','Formato institucional de notas oficiales', 'Certificado','PDF',220)
  insPlt.run(2,'Constancia de Egresado','Formato para egresados por programa académico','Constancia','PDF',210)
  insPlt.run(3,'Diploma de Licenciatura','Plantilla de diploma con control de firmas','Diploma','PDF',520)

  // Instituciones
  const insInst = db.prepare('INSERT INTO instituciones (nombre,tipo,pais,ciudad,contacto,email) VALUES (?,?,?,?,?,?)')
  insInst.run('Universidad Nacional Mayor de San Marcos','Universidad Nacional','Perú','Lima','Dr. José Pereyra','convenios@unmsm.edu.pe')
  insInst.run('Pontificia Universidad Católica del Perú','Universidad Privada','Perú','Lima','Lic. Carla Ruíz','relaciones@pucp.edu.pe')
  insInst.run('Universidad Adventista del Plata','Universidad Adventista','Argentina','Libertador San Martín','Dr. Carlos Matta','rie@uap.edu.ar')

  // Notificaciones
  const insNotif = db.prepare('INSERT INTO notificaciones (usuario_id,titulo,mensaje,tipo,leida,created_at) VALUES (?,?,?,?,?,?)')
  insNotif.run(3,'Solicitud Aprobada','Tu Certificado de Matrícula está listo para pago','success',0, ago(0.08))
  insNotif.run(3,'Recordatorio de Pago','2 pagos pendientes requieren tu atención','warning',0, ago(0.2))
  insNotif.run(3,'Mantenimiento del Sistema','El portal no estará disponible el 20 Jun, 2-4 AM','info',0, ago(1))
  insNotif.run(1,'Nueva Solicitud Urgente','Se recibió una solicitud urgente de Juan Perez','error',0, ago(0.04))
  insNotif.run(1,'Solicitud Completada','La solicitud REQ-2024-1009 fue emitida','success',1, ago(0.33))
  insNotif.run(2,'Pago por validar','Hay comprobantes pendientes de revisión en Finanzas','warning',0, ago(0.12))
  insNotif.run(9,'Bandeja actualizada','Se asignaron nuevos trámites para validar','info',0, ago(0.18))
  insNotif.run(12,'Trámite en revisión','Tu certificado de bachiller está siendo validado','info',0, ago(0.5))
  insNotif.run(13,'Solicitud registrada','Tu constancia de modalidad fue enviada correctamente','success',0, ago(0.3))

  seedOperationalConfig(db)
  console.log('✓ Datos UPeU Lima cargados')
}

function seedOperationalConfig(db) {
  const nowIso = () => new Date().toISOString()
  const countFirmas = db.prepare('SELECT COUNT(*) AS c FROM firmas_config').get().c
  if (countFirmas === 0) {
    const ins = db.prepare('INSERT INTO firmas_config (nombre,cargo,unidad,tipo,modo,orden,activo,sello_texto,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    ins.run('Secretaría General LAMB University','Secretaría General','Secretaría General','vb','automatico',1,1,'VB Secretaría General - validación institucional',nowIso(),nowIso())
    ins.run('Consejo de Facultad','Órgano colegiado académico','Facultad correspondiente','consejo','manual',2,1,'Aprobado por Consejo de Facultad según acta registrada',nowIso(),nowIso())
    ins.run('Consejo Universitario','Órgano superior universitario','Rectorado','consejo','manual',3,1,'Aprobado por Consejo Universitario según acuerdo registrado',nowIso(),nowIso())
    ins.run('Rectorado LAMB University','Rector','Rectorado','firma','manual',4,1,'Firmado digitalmente por Rectorado',nowIso(),nowIso())
    ins.run('Decanato correspondiente','Decano(a)','Decanato','firma','manual',5,1,'Firmado digitalmente por Decanato',nowIso(),nowIso())
  }

  // Plantillas demostrativas para firmas/VB. No sustituyen firma real; solo prueban el motor de variables.
  const firmaDemoDefault = `[{{firma_tipo}} DEMO - SIN VALIDEZ LEGAL] {{firma_nombre}}\n{{firma_cargo}} - {{firma_unidad}}\nSello: {{firma_sello}}\nCódigo demo: {{firma_codigo}}\nFecha: {{fecha_firma}}`
  db.prepare(`UPDATE firmas_config
    SET plantilla_demo=COALESCE(NULLIF(plantilla_demo,''), ?),
        demo_firma=COALESCE(demo_firma, 1),
        updated_at=?
    WHERE activo=1`).run(firmaDemoDefault, nowIso())

  const rutas = db.prepare('SELECT * FROM rutas_aprobacion').all()
  const existingStage = db.prepare('SELECT id FROM etapas_ruta WHERE ruta_aprobacion_id=? AND lower(nombre)=lower(?) LIMIT 1')
  const insStage = db.prepare('INSERT INTO etapas_ruta (ruta_aprobacion_id,orden,nombre,responsable,requiere_aprobacion,tipo,requiere_firma) VALUES (?,?,?,?,?,?,?)')
  for (const ruta of rutas) {
    const doc = db.prepare('SELECT * FROM documentos_servicio WHERE id=?').get(ruta.documento_servicio_id)
    const name = String(doc?.nombre || '').toLowerCase()
    const isCouncil = name.includes('bachiller') || name.includes('licenciatura') || name.includes('diploma')
    const isCertificate = name.includes('certificado') || name.includes('record') || name.includes('constancia')
    if (isCouncil) {
      const required = [
        [1,'Recepción','Secretaría General',0,'recepcion',0],
        [2,'Validación de requisitos','Registro Académico',1,'validacion',0],
        [3,'VB Secretaría General','Secretaría General',1,'vb',1],
        [4,'Aprobación Consejo de Facultad','Consejo de Facultad',1,'consejo',0],
        [5,'Aprobación Consejo Universitario','Consejo Universitario',1,'consejo',0],
        [6,'Firma Decanato','Decanato',1,'firma',1],
        [7,'Firma Rectorado','Rectorado',1,'firma',1],
        [8,'Registro y entrega','Archivo Central',0,'entrega',0],
      ]
      required.forEach(([orden,nombre,responsable,req,tipo,reqFirma]) => {
        if (!existingStage.get(ruta.id, nombre)) insStage.run(ruta.id, orden, nombre, responsable, req, tipo, reqFirma)
      })
    } else if (isCertificate) {
      const required = [
        [1,'Recepción','Mesa de partes',0,'recepcion',0],
        [2,'Validación de requisitos','Registro Académico',1,'validacion',0],
        [3,'VB Secretaría General','Secretaría General',1,'vb',1],
        [4,'Emisión de documento','Secretaría General',1,'emision',0],
        [5,'Firma responsable','Responsable del trámite',1,'firma',1],
        [6,'Entrega','Portal virtual',0,'entrega',0],
      ]
      required.forEach(([orden,nombre,responsable,req,tipo,reqFirma]) => {
        if (!existingStage.get(ruta.id, nombre)) insStage.run(ruta.id, orden, nombre, responsable, req, tipo, reqFirma)
      })
    }
  }

  // Crea ruta para documentos sin ruta explícita.
  const docsSinRuta = db.prepare('SELECT d.* FROM documentos_servicio d LEFT JOIN rutas_aprobacion r ON r.documento_servicio_id=d.id WHERE r.id IS NULL').all()
  const insRuta = db.prepare('INSERT INTO rutas_aprobacion (documento_servicio_id,nombre,descripcion,total_etapas,aprobaciones_requeridas,tiempo_respuesta_dias,activo) VALUES (?,?,?,?,?,?,1)')
  for (const doc of docsSinRuta) {
    const rid = insRuta.run(doc.id, `Ruta ${doc.nombre}`, `Flujo operativo para ${doc.nombre}`, 4, 1, doc.dias_habiles || 5).lastInsertRowid
    insStage.run(rid,1,'Recepción','Mesa de partes',0,'recepcion',0)
    insStage.run(rid,2,'Validación de requisitos',doc.responsable || 'Área responsable',1,'validacion',0)
    insStage.run(rid,3,'VB Secretaría General','Secretaría General',1,'vb',1)
    insStage.run(rid,4,'Entrega','Portal virtual',0,'entrega',0)
  }

  backfillSolicitudWorkflow(db)


  // Roles operativos especializados para cierre funcional.
  const hashRole = (p) => bcrypt.hashSync(p, 10)
  const roleUsers = [
    ['Felipe','García Finanzas','felipe.finanzas@upeu.edu.pe','sec123','finanzas','Analista de pagos','Finanzas'],
    ['Patricia','Registro Académico','patricia.registro@upeu.edu.pe','sec123','registro_academico','Especialista académico','Registro Académico'],
    ['Carmen','Consejo Facultad','carmen.consejo.facultad@upeu.edu.pe','sec123','consejo_facultad','Secretaria de Consejo de Facultad','Consejo de Facultad'],
    ['Miguel','Consejo Universitario','miguel.consejo.universitario@upeu.edu.pe','sec123','consejo_universitario','Secretario de Consejo Universitario','Consejo Universitario'],
    ['Rectorado','LAMB University','rectorado.lamb@upeu.edu.pe','sec123','rectorado','Rectorado','Rectorado'],
    ['Marta','Secretaría General','marta.secretaria.general@upeu.edu.pe','sec123','secretaria_general','Secretaría General','Secretaría General'],
  ]
  const upsertRoleUser = db.prepare(`INSERT OR IGNORE INTO usuarios (nombre,apellidos,email,password,rol,cargo,unidad,activo,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)`)
  roleUsers.forEach(u => upsertRoleUser.run(u[0],u[1],u[2],hashRole(u[3]),u[4],u[5],u[6],1,nowIso(),nowIso()))

  // Completa contenido y archivo lógico de plantillas seed para que Ver/Descargar no fallen.
  // Estas plantillas son demostrativas y usan variables visibles para evidenciar la capacidad del sistema.
  const templateBase = {
    certificado: `CERTIFICADO DEMOSTRATIVO\n\nLAMB University certifica, para fines de demostración del sistema, que {{nombre_completo}}, identificado(a) con DNI {{dni}} y código universitario {{codigo_estudiante}}, registra información académica asociada al trámite {{documento}}.\n\nPrograma: {{programa}}\nFacultad: {{facultad}}\nSolicitud: {{codigo_solicitud}}\nFecha de emisión: {{fecha}}\nCódigo de verificación: {{codigo_verificacion}}\n\n{{watermark}}`,
    constancia: `CONSTANCIA DEMOSTRATIVA\n\nSe deja constancia, únicamente para demostración funcional, que {{nombre_completo}} pertenece al programa {{programa}} de la {{facultad}} y solicitó el trámite {{documento}} mediante el expediente {{codigo_solicitud}}.\n\nEmitido el {{fecha}}. Código: {{codigo_verificacion}}.\n\n{{watermark}}`,
    diploma: `DIPLOMA / GRADO DEMOSTRATIVO\n\nEl presente documento demuestra la generación automatizada de un documento de grado para {{nombre_completo}}, DNI {{dni}}, código {{codigo_estudiante}}, del programa {{programa}}.\n\nTrámite: {{documento}}\nSolicitud: {{codigo_solicitud}}\nFecha: {{fecha}}\nVerificación: {{codigo_verificacion}}\n\nEste formato requiere VB, consejo y firmas configurables. {{watermark}}`,
    record: `RÉCORD ACADÉMICO DEMOSTRATIVO\n\nEstudiante: {{nombre_completo}}\nDNI: {{dni}}\nCódigo: {{codigo_estudiante}}\nPrograma: {{programa}}\nFacultad: {{facultad}}\nSolicitud: {{codigo_solicitud}}\nFecha: {{fecha}}\nCódigo de verificación: {{codigo_verificacion}}\n\n{{watermark}}`,
    default: `DOCUMENTO DEMOSTRATIVO LAMB\n\nPor medio del presente, LAMB University certifica que {{nombre_completo}}, identificado(a) con DNI {{dni}} y código universitario {{codigo_estudiante}}, registra el trámite {{documento}} asociado a la solicitud {{codigo_solicitud}} en el programa {{programa}} de la {{facultad}}.\n\nEste documento se emite en la fecha {{fecha}} y cuenta con código de verificación {{codigo_verificacion}}.\n\n{{watermark}}`
  }
  db.prepare(`UPDATE plantillas SET contenido=COALESCE(NULLIF(contenido,''),?), formato=COALESCE(NULLIF(formato,''),'PDF'), tipo_archivo=COALESCE(NULLIF(tipo_archivo,''),'application/pdf'), archivo=COALESCE(NULLIF(archivo,''), lower(replace(nombre,' ', '_')) || '.pdf'), updated_at=? WHERE activo=1`).run(templateBase.default, nowIso())
  db.prepare(`UPDATE plantillas SET contenido=?, updated_at=? WHERE activo=1 AND lower(nombre) LIKE '%certificado%'`).run(templateBase.certificado, nowIso())
  db.prepare(`UPDATE plantillas SET contenido=?, updated_at=? WHERE activo=1 AND lower(nombre) LIKE '%constancia%'`).run(templateBase.constancia, nowIso())
  db.prepare(`UPDATE plantillas SET contenido=?, updated_at=? WHERE activo=1 AND (lower(nombre) LIKE '%diploma%' OR lower(nombre) LIKE '%bachiller%' OR lower(nombre) LIKE '%licenciatura%')`).run(templateBase.diploma, nowIso())
  db.prepare(`UPDATE plantillas SET contenido=?, updated_at=? WHERE activo=1 AND (lower(nombre) LIKE '%record%' OR lower(nombre) LIKE '%récord%')`).run(templateBase.record, nowIso())


  seedAcademicWithdrawalDemo(db)

  const cfg = db.prepare('INSERT OR IGNORE INTO sistema_config (clave,valor,descripcion,updated_at) VALUES (?,?,?,?)')
  cfg.run('approval_mode','colegiado_vb_firma','Modo de aprobación: requisitos, VB, consejo y firmas',nowIso())
  cfg.run('storage_mode',process.env.STORAGE_PROVIDER || 'local','Modo de almacenamiento de adjuntos',nowIso())
  cfg.run('system_enabled','1','Disponibilidad general del sistema: 1 habilitado, 0 inhabilitado',nowIso())
  cfg.run('system_disabled_message','El sistema se encuentra temporalmente inhabilitado por mantenimiento.','Mensaje visible cuando el sistema se inhabilita desde la ruta secreta',nowIso())
  cfg.run('chatbot_enabled','1','Habilita o deshabilita el chatbot de consultas del portal',nowIso())
  cfg.run('chatbot_welcome','Hola, soy el asistente LAMB. Puedo ayudarte con trámites, requisitos, pagos, adjuntos, estados, firmas, VB y aprobaciones de consejo.','Mensaje inicial del chatbot',nowIso())
  cfg.run('demo_documents_enabled','1','Permite usar plantillas demostrativas cuando falta una plantilla documental específica',nowIso())
  cfg.run('demo_signatures_enabled','1','Permite renderizar firmas/VB demostrativos cuando aún no existe firma real aplicada',nowIso())
  cfg.run('demo_watermark','DEMO / SIN VALIDEZ LEGAL - No sustituye firma ni documento oficial','Marca visible en documentos y firmas demostrativas',nowIso())

  // Configuración del integrador académico. Por defecto usa la API LAMB Trámites dev y fallback local.
  cfg.run('academic_sync_enabled','1','Habilita la sincronización académica de alumnos/cursos',nowIso())
  cfg.run('academic_sync_source','api','Origen de datos: local, api o disabled',nowIso())
  cfg.run('academic_sync_on_login','1','Sincroniza datos académicos cada vez que un alumno inicia sesión',nowIso())
  cfg.run('academic_sync_fallback_local','1','Si la API externa falla, conserva/siembra datos locales de demostración',nowIso())
  cfg.run('academic_sync_push_on_withdrawal','1','Al cerrar retiro, actualiza espejo local y empuja al servicio externo si está configurado',nowIso())
  cfg.run('academic_api_contract','lamb_tramites','Contrato de API académica: lamb_tramites o generic',nowIso())
  cfg.run('academic_api_auth_scheme','raw','Authorization: raw usa el token tal cual; bearer antepone Bearer',nowIso())
  cfg.run('academic_api_base_url',process.env.ACADEMIC_API_BASE_URL || 'https://www.upeu.dev/lamb-academic/backs/resources','URL base del sistema académico externo',nowIso())
  cfg.run('academic_api_token',process.env.ACADEMIC_API_STATIC_TOKEN || '','Token Authorization opcional para consumir la API académica',nowIso())
  cfg.run('academic_api_static_token',process.env.ACADEMIC_API_STATIC_TOKEN || '','Token estático API académica desde entorno',nowIso())
  cfg.run('academic_api_student_endpoint','/api/lamb-tramites/student-academic-info','Endpoint alumno. POST { username }',nowIso())
  cfg.run('academic_api_courses_endpoint','/api/lamb-tramites/student-academic-info','Endpoint cursos del alumno. Para contrato LAMB se lee curso_alumno del mismo payload',nowIso())
  cfg.run('academic_api_withdrawal_endpoint','/api/lamb-tramites/withdraw-courses','Endpoint retiro. POST { codigo, id_curso_alumno }',nowIso())
  cfg.run('academic_api_timeout_ms','12000','Timeout de llamadas HTTP al sistema académico',nowIso())
}

function backfillSolicitudWorkflow(db) {
  const nowIso = () => new Date().toISOString()
  const solicitudes = db.prepare('SELECT * FROM solicitudes').all()
  const getReqs = db.prepare('SELECT * FROM requisitos WHERE documento_servicio_id=? AND activo=1 ORDER BY orden')
  const insSolReq = db.prepare('INSERT OR IGNORE INTO solicitud_requisitos (solicitud_id,requisito_id,estado,fuente,validado_at,observacion,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
  const getRuta = db.prepare('SELECT * FROM rutas_aprobacion WHERE documento_servicio_id=? AND activo=1 ORDER BY id LIMIT 1')
  const getEtapas = db.prepare('SELECT * FROM etapas_ruta WHERE ruta_aprobacion_id=? ORDER BY orden,id')
  const insSolEtapa = db.prepare('INSERT OR IGNORE INTO solicitud_etapas (solicitud_id,ruta_aprobacion_id,etapa_ruta_id,orden,nombre,responsable,tipo,estado,requiere_aprobacion,requiere_firma,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')

  for (const s of solicitudes) {
    const reqs = getReqs.all(s.documento_servicio_id)
    for (const r of reqs) {
      const estado = r.tipo === 'automatico' ? 'aprobado' : 'pendiente'
      const fuente = r.tipo === 'automatico' ? 'sistema_academico' : 'manual'
      insSolReq.run(s.id, r.id, estado, fuente, r.tipo === 'automatico' ? nowIso() : null, r.tipo === 'automatico' ? 'Validación automática precargada' : null, nowIso(), nowIso())
    }
    const ruta = getRuta.get(s.documento_servicio_id)
    if (ruta) {
      const etapas = getEtapas.all(ruta.id)
      for (const e of etapas) {
        let estado = 'pendiente'
        if ((s.etapa_actual || 1) > e.orden || s.estado === 'emitida' || s.estado === 'entregada') estado = 'aprobada'
        if (s.estado === 'rechazada' && e.orden === (s.etapa_actual || 1)) estado = 'rechazada'
        insSolEtapa.run(s.id, ruta.id, e.id, e.orden, e.nombre, e.responsable, e.tipo || 'revision', estado, e.requiere_aprobacion ?? 1, e.requiere_firma || 0, nowIso(), nowIso())
      }
    }
  }
}


function seedAcademicWithdrawalDemo(db) {
  const nowIso = () => new Date().toISOString()
  const getScalar = (sql, ...args) => {
    const row = db.prepare(sql).get(...args)
    return row ? Object.values(row)[0] : null
  }
  const catId = (() => {
    const existing = db.prepare("SELECT id FROM categorias WHERE lower(nombre)=lower('Retiros académicos') LIMIT 1").get()
    if (existing) return existing.id
    return db.prepare('INSERT INTO categorias (nombre,descripcion,icono,orden,activo) VALUES (?,?,?,?,1)').run('Retiros académicos','Retiro definitivo, temporal y de asignatura con integración académica','log-out',9).lastInsertRowid
  })()
  const upsertDoc = (nombre, codigo, descripcion) => {
    let row = db.prepare('SELECT id FROM documentos_servicio WHERE codigo=? LIMIT 1').get(codigo)
    if (!row) {
      const id = db.prepare('INSERT INTO documentos_servicio (categoria_id,nombre,codigo,descripcion,costo,responsable,dias_habiles,activo) VALUES (?,?,?,?,?,?,?,1)').run(catId,nombre,codigo,descripcion,0,'Secretaría General',5).lastInsertRowid
      row = { id }
    }
    const reqs = [
      ['Motivo sustentado','Describe el motivo académico/administrativo del retiro.',1,'manual',1],
      ['Selección de cursos','El alumno debe seleccionar los cursos matriculados que desea retirar.', codigo==='RET-ASIG' ? 1 : 0, 'seleccion_cursos',2],
      ['Validación académica automática','Verifica matrícula vigente y cursos activos del alumno.',1,'automatico',3],
    ]
    const insReq = db.prepare('INSERT INTO requisitos (documento_servicio_id,nombre,descripcion,obligatorio,tipo,orden,activo) VALUES (?,?,?,?,?,?,1)')
    reqs.forEach(r => { if (!db.prepare('SELECT id FROM requisitos WHERE documento_servicio_id=? AND nombre=? LIMIT 1').get(row.id, r[0])) insReq.run(row.id, ...r) })
    let ruta = db.prepare('SELECT * FROM rutas_aprobacion WHERE documento_servicio_id=? AND activo=1 ORDER BY id LIMIT 1').get(row.id)
    if (!ruta) {
      const rid = db.prepare('INSERT INTO rutas_aprobacion (documento_servicio_id,nombre,descripcion,total_etapas,aprobaciones_requeridas,tiempo_respuesta_dias,activo,version) VALUES (?,?,?,?,?,?,1,1)').run(row.id,`Ruta ${nombre}`,`Director de Escuela valida y Secretaría General procesa ${nombre}`,4,2,5).lastInsertRowid
      ruta = { id: rid }
    }
    const stages = [
      [1,'Recepción','Mesa de partes',0,'recepcion',0],
      [2,'Revisión Director de Escuela','Director de Escuela',1,'director_escuela',0],
      [3,'Procesamiento Secretaría General','Secretaría General',1,'procesamiento_retiro',1],
      [4,'Actualización académica y cierre','Sistema académico / Secretaría General',0,'sync_academico',0],
    ]
    const insStage = db.prepare('INSERT INTO etapas_ruta (ruta_aprobacion_id,orden,nombre,responsable,requiere_aprobacion,tipo,requiere_firma) VALUES (?,?,?,?,?,?,?)')
    stages.forEach(st => { if (!db.prepare('SELECT id FROM etapas_ruta WHERE ruta_aprobacion_id=? AND orden=? LIMIT 1').get(ruta.id, st[0])) insStage.run(ruta.id, ...st) })
    return row.id
  }
  upsertDoc('Retiro definitivo','RET-DEF','Cese definitivo del vínculo académico del alumno, sujeto a revisión de Dirección de Escuela y procesamiento por Secretaría General.')
  upsertDoc('Retiro temporal','RET-TEMP','Suspensión temporal de estudios, con trazabilidad académica y procesamiento por Secretaría General.')
  upsertDoc('Retiro de asignatura','RET-ASIG','Retiro de uno o más cursos matriculados. Requiere selección de cursos, motivo y aprobación de Dirección de Escuela.')

  const users = db.prepare('SELECT e.*,u.nombre,u.apellidos,u.email,u.dni,u.telefono,p.nombre AS programa,p.codigo AS programa_codigo FROM estudiantes e JOIN usuarios u ON e.usuario_id=u.id JOIN programas p ON e.programa_id=p.id').all()
  const insProgEst = db.prepare('INSERT OR IGNORE INTO acad_programa_estudio (id_programa_estudio,nombre,nombre_corto,codigo,estado) VALUES (?,?,?,?,?)')
  const insPlanProg = db.prepare('INSERT OR IGNORE INTO acad_plan_programa (id_plan_programa,id_plan,id_programa_estudio,total_creditos,estado) VALUES (?,?,?,?,?)')
  const insPersona = db.prepare('INSERT OR IGNORE INTO persona (id_persona,nombre,paterno,materno,codigo) VALUES (?,?,?,?,?)')
  const insPN = db.prepare('INSERT OR IGNORE INTO persona_natural (id_persona,num_documento,correo,correo_inst,celular) VALUES (?,?,?,?,?)')
  const insCurso = db.prepare('INSERT OR IGNORE INTO acad_curso (id_curso,nombre,codigo,estado) VALUES (?,?,?,?)')
  const insDet = db.prepare('INSERT OR IGNORE INTO acad_curso_detalle (id_curso_detalle,id_curso,credito,hp,ht,hnp,codigo,estado) VALUES (?,?,?,?,?,?,?,?)')
  const insPlanCurso = db.prepare('INSERT OR IGNORE INTO acad_plan_curso (id_plan_curso,id_plan,id_curso_detalle,ciclo,codigo,estado) VALUES (?,?,?,?,?,?)')
  const insCarga = db.prepare('INSERT OR IGNORE INTO acad_carga_curso (id_carga_curso,id_semestre_programa,id_curso_modo,id_curso_detalle,grupo,estado_curso,codigo,cerrado,disponible) VALUES (?,?,?,?,?,?,?,?,?)')
  const insCA = db.prepare('INSERT OR IGNORE INTO acad_curso_alumno (id_persona,estudiante_id,id_plan_programa,id_carga_curso,id_curso_detalle,id_tipo_tramite,id_tipo_condicion,id_plan_curso,promedio,codigo,estado,observacion,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
  const baseCourses = [
    ['MAT101','Cálculo I',4], ['INF201','Programación II',4], ['INF305','Base de Datos',3], ['EST202','Estadística Aplicada',3], ['ADM110','Gestión Universitaria',2]
  ]
  users.forEach((e, idx) => {
    const idPersona = 100000 + e.id
    const progId = 2000 + (e.programa_id || 1)
    const planProgId = 3000 + (e.programa_id || 1)
    insProgEst.run(progId, e.programa || 'Programa académico', e.programa_codigo || 'PROG', e.programa_codigo || `P${progId}`, '1')
    insPlanProg.run(planProgId, 100 + (e.programa_id || 1), progId, 220, '1')
    const parts = String(e.apellidos || '').split(/\s+/)
    insPersona.run(idPersona, e.nombre || 'Alumno', parts[0] || '', parts.slice(1).join(' '), e.codigo_estudiante)
    insPN.run(idPersona, e.dni || '', e.email || '', e.email || '', e.telefono || '')
    baseCourses.forEach((c, i) => {
      const idCurso = 4000 + i
      const idDet = 5000 + i
      const idPlanCurso = 6000 + i
      const idCarga = 7000 + idx*10 + i
      insCurso.run(idCurso, c[1], c[0], '1')
      insDet.run(idDet, idCurso, c[2], 2, 2, 2, c[0], '1')
      insPlanCurso.run(idPlanCurso, 100 + (e.programa_id || 1), idDet, e.ciclo || 1, c[0], '1')
      insCarga.run(idCarga, 20261, idPlanCurso, idDet, String.fromCharCode(65 + (idx % 3)), '1', `${c[0]}-${e.codigo_estudiante}`, 'N', '1')
      insCA.run(idPersona, e.id, planProgId, idCarga, idDet, 1, 1, idPlanCurso, 0, `${c[0]}-${e.codigo_estudiante}`, '1', 'Matrícula activa demo sincronizable', nowIso(), nowIso())
    })
  })
  // usuario Director de Escuela para operar la etapa intermedia.
  const hash = (p) => bcrypt.hashSync(p, 10)
  db.prepare(`INSERT OR IGNORE INTO usuarios (nombre,apellidos,email,password,rol,cargo,unidad,activo,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run('David','Director de Escuela','director.escuela@upeu.edu.pe',hash('sec123'),'director_escuela','Director de Escuela','Escuela Profesional',1,nowIso(),nowIso())
}

module.exports = { getDb, setupSchema, seedData, seedOperationalConfig, backfillSolicitudWorkflow, audit }
