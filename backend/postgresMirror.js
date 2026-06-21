const { Pool } = require('pg')

let pool = null
function enabled() {
  return String(process.env.POSTGRES_ACADEMIC_ENABLED || '0') === '1' && !!(process.env.DATABASE_URL || process.env.POSTGRES_HOST)
}
function getPool() {
  if (!enabled()) return null
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL || undefined,
      host: process.env.POSTGRES_HOST || undefined,
      port: Number(process.env.POSTGRES_PORT || 5432),
      database: process.env.POSTGRES_DB || 'lamb_tramites',
      user: process.env.POSTGRES_USER || 'lamb_user',
      password: process.env.POSTGRES_PASSWORD || 'lamb_pg_2026',
      max: 4,
      idleTimeoutMillis: 10000,
    })
  }
  return pool
}
async function query(sql, params=[]) {
  const p = getPool()
  if (!p) return null
  return p.query(sql, params)
}
async function mirrorStudentFromSqlite(db, estudianteId) {
  if (!enabled()) return { enabled:false }
  const estudiante = db.prepare(`SELECT e.*,u.nombre,u.apellidos,u.email,u.dni,u.telefono,p.nombre AS programa_nombre,p.codigo AS programa_codigo
    FROM estudiantes e JOIN usuarios u ON u.id=e.usuario_id LEFT JOIN programas p ON p.id=e.programa_id WHERE e.id=?`).get(estudianteId)
  if (!estudiante) return { enabled:true, mirrored:false, reason:'student_not_found' }
  const idPersona = 100000 + Number(estudiante.id)
  const idProg = 2000 + Number(estudiante.programa_id || 1)
  const idPlanProg = 3000 + Number(estudiante.programa_id || 1)
  const ap = String(estudiante.apellidos || '').split(/\s+/)
  const courses = db.prepare(`SELECT ca.*, ac.nombre AS curso_nombre, ac.codigo AS curso_codigo, acd.credito AS creditos, acd.hp, acd.ht, acd.hnp
    FROM acad_curso_alumno ca
    LEFT JOIN acad_curso_detalle acd ON acd.id_curso_detalle=ca.id_curso_detalle
    LEFT JOIN acad_curso ac ON ac.id_curso=acd.id_curso
    WHERE ca.estudiante_id=?`).all(estudiante.id)
  const client = await getPool().connect()
  try {
    await client.query('BEGIN')
    await client.query(`INSERT INTO "MOISES"."PERSONA" ("ID_PERSONA","NOMBRE","PATERNO","MATERNO","CODIGO","LAST_SYNC_AT","SYNC_SOURCE","EXTERNAL_PAYLOAD_JSON")
      VALUES ($1,$2,$3,$4,$5,now(),'lamb_login_sync',$6)
      ON CONFLICT ("ID_PERSONA") DO UPDATE SET "NOMBRE"=EXCLUDED."NOMBRE","PATERNO"=EXCLUDED."PATERNO","MATERNO"=EXCLUDED."MATERNO","CODIGO"=EXCLUDED."CODIGO","LAST_SYNC_AT"=now(),"SYNC_SOURCE"='lamb_login_sync',"EXTERNAL_PAYLOAD_JSON"=EXCLUDED."EXTERNAL_PAYLOAD_JSON"`,
      [idPersona, estudiante.nombre, ap[0] || '', ap.slice(1).join(' '), estudiante.codigo_estudiante, JSON.stringify(estudiante)])
    await client.query(`INSERT INTO "MOISES"."PERSONA_NATURAL" ("ID_PERSONA","NUM_DOCUMENTO","CORREO","CORREO_INST","CELULAR","LAST_SYNC_AT","SYNC_SOURCE")
      VALUES ($1,$2,$3,$4,$5,now(),'lamb_login_sync')
      ON CONFLICT ("ID_PERSONA") DO UPDATE SET "NUM_DOCUMENTO"=EXCLUDED."NUM_DOCUMENTO","CORREO"=EXCLUDED."CORREO","CORREO_INST"=EXCLUDED."CORREO_INST","CELULAR"=EXCLUDED."CELULAR","LAST_SYNC_AT"=now(),"SYNC_SOURCE"='lamb_login_sync'`,
      [idPersona, estudiante.dni || '', estudiante.email || '', estudiante.email || '', estudiante.telefono || ''])
    await client.query(`INSERT INTO "DAVID"."ACAD_PROGRAMA_ESTUDIO" ("ID_PROGRAMA_ESTUDIO","NOMBRE","NOMBRE_CORTO","NOMBRE_CERTIFICADO","CODIGO","ESTADO","LAST_SYNC_AT","SYNC_SOURCE")
      VALUES ($1,$2,$3,$4,$5,'1',now(),'lamb_login_sync')
      ON CONFLICT ("ID_PROGRAMA_ESTUDIO") DO UPDATE SET "NOMBRE"=EXCLUDED."NOMBRE","NOMBRE_CORTO"=EXCLUDED."NOMBRE_CORTO","NOMBRE_CERTIFICADO"=EXCLUDED."NOMBRE_CERTIFICADO","CODIGO"=EXCLUDED."CODIGO","LAST_SYNC_AT"=now(),"SYNC_SOURCE"='lamb_login_sync'`,
      [idProg, estudiante.programa_nombre || 'Programa académico', estudiante.programa_codigo || 'PROG', estudiante.programa_nombre || 'Programa académico', estudiante.programa_codigo || `P${idProg}`])
    await client.query(`INSERT INTO "DAVID"."ACAD_PLAN_PROGRAMA" ("ID_PLAN_PROGRAMA","ID_PLAN","ID_PROGRAMA_ESTUDIO","TOTAL_CREDITOS","ESTADO","LAST_SYNC_AT","SYNC_SOURCE")
      VALUES ($1,$2,$3,220,'1',now(),'lamb_login_sync') ON CONFLICT ("ID_PLAN_PROGRAMA") DO UPDATE SET "ID_PROGRAMA_ESTUDIO"=EXCLUDED."ID_PROGRAMA_ESTUDIO","LAST_SYNC_AT"=now(),"SYNC_SOURCE"='lamb_login_sync'`,
      [idPlanProg, 100 + Number(estudiante.programa_id || 1), idProg])
    await client.query(`INSERT INTO "MOISES"."PERSONA_NATURAL_ALUMNO" ("ID_PERSONA","CODIGO_ESTUDIANTE","ID_PLAN_PROGRAMA","ESTADO","LAST_SYNC_AT","SYNC_SOURCE")
      VALUES ($1,$2,$3,'1',now(),'lamb_login_sync') ON CONFLICT ("ID_PERSONA") DO UPDATE SET "CODIGO_ESTUDIANTE"=EXCLUDED."CODIGO_ESTUDIANTE","ID_PLAN_PROGRAMA"=EXCLUDED."ID_PLAN_PROGRAMA","ESTADO"=EXCLUDED."ESTADO","LAST_SYNC_AT"=now(),"SYNC_SOURCE"='lamb_login_sync'`,
      [idPersona, estudiante.codigo_estudiante, idPlanProg])
    for (const c of courses) {
      const idCurso = Number(c.id_curso || (400000 + Number(c.id_curso_detalle || 0)))
      const idDet = Number(c.id_curso_detalle || (500000 + Number(c.id_curso_alumno || 0)))
      const idPlanCurso = Number(c.id_plan_curso || (600000 + Number(c.id_curso_alumno || 0)))
      const idCarga = Number(c.id_carga_curso || (700000 + Number(c.id_curso_alumno || 0)))
      await client.query(`INSERT INTO "DAVID"."ACAD_CURSO" ("ID_CURSO","NOMBRE","CODIGO","ESTADO","LAST_SYNC_AT","SYNC_SOURCE") VALUES ($1,$2,$3,'1',now(),'lamb_login_sync') ON CONFLICT ("ID_CURSO") DO UPDATE SET "NOMBRE"=EXCLUDED."NOMBRE","CODIGO"=EXCLUDED."CODIGO","LAST_SYNC_AT"=now(),"SYNC_SOURCE"='lamb_login_sync'`, [idCurso, c.curso_nombre || 'Curso', c.curso_codigo || String(idCurso)])
      await client.query(`INSERT INTO "DAVID"."ACAD_CURSO_DETALLE" ("ID_CURSO_DETALLE","ID_CURSO","CREDITO","HP","HT","HNP","CODIGO","ESTADO","LAST_SYNC_AT","SYNC_SOURCE") VALUES ($1,$2,$3,$4,$5,$6,$7,'1',now(),'lamb_login_sync') ON CONFLICT ("ID_CURSO_DETALLE") DO UPDATE SET "ID_CURSO"=EXCLUDED."ID_CURSO","CREDITO"=EXCLUDED."CREDITO","CODIGO"=EXCLUDED."CODIGO","LAST_SYNC_AT"=now(),"SYNC_SOURCE"='lamb_login_sync'`, [idDet, idCurso, Number(c.creditos || 0), Number(c.hp || 0), Number(c.ht || 0), Number(c.hnp || 0), c.curso_codigo || String(idDet)])
      await client.query(`INSERT INTO "DAVID"."ACAD_PLAN_CURSO" ("ID_PLAN_CURSO","ID_PLAN","ID_CURSO_DETALLE","CICLO","CODIGO","ESTADO","LAST_SYNC_AT","SYNC_SOURCE") VALUES ($1,$2,$3,$4,$5,'1',now(),'lamb_login_sync') ON CONFLICT ("ID_PLAN_CURSO") DO UPDATE SET "ID_CURSO_DETALLE"=EXCLUDED."ID_CURSO_DETALLE","LAST_SYNC_AT"=now(),"SYNC_SOURCE"='lamb_login_sync'`, [idPlanCurso, 100 + Number(estudiante.programa_id || 1), idDet, Number(estudiante.ciclo || 1), c.curso_codigo || String(idPlanCurso)])
      await client.query(`INSERT INTO "DAVID"."ACAD_CARGA_CURSO" ("ID_CARGA_CURSO","ID_SEMESTRE_PROGRAMA","ID_CURSO_MODO","ID_CURSO_DETALLE","GRUPO","ESTADO_CURSO","CODIGO","CERRADO","DISPONIBLE","LAST_SYNC_AT","SYNC_SOURCE") VALUES ($1,$2,$3,$4,$5,'1',$6,'N','1',now(),'lamb_login_sync') ON CONFLICT ("ID_CARGA_CURSO") DO UPDATE SET "ID_CURSO_DETALLE"=EXCLUDED."ID_CURSO_DETALLE","CODIGO"=EXCLUDED."CODIGO","LAST_SYNC_AT"=now(),"SYNC_SOURCE"='lamb_login_sync'`, [idCarga, Number(c.id_semestre_programa || 20261), idPlanCurso, idDet, c.grupo || 'A', c.codigo || `${c.curso_codigo || idDet}-${estudiante.codigo_estudiante}`])
      await client.query(`INSERT INTO "DAVID"."ACAD_CURSO_ALUMNO" ("ID_CURSO_ALUMNO","ID_PERSONA","ID_PLAN_PROGRAMA","ID_CARGA_CURSO","ID_CURSO_DETALLE","ID_TIPO_TRAMITE","ID_TIPO_CONDICION","ID_PLAN_CURSO","PROMEDIO","CODIGO","ESTADO","FECHA_FIN_CURSO","OBSERVACION","SOLICITUD_RETIRO_ID","LAST_SYNC_AT","SYNC_SOURCE","EXTERNAL_PAYLOAD_JSON")
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,now(),'lamb_login_sync',$15)
        ON CONFLICT ("ID_CURSO_ALUMNO") DO UPDATE SET "ESTADO"=EXCLUDED."ESTADO","FECHA_FIN_CURSO"=EXCLUDED."FECHA_FIN_CURSO","OBSERVACION"=EXCLUDED."OBSERVACION","SOLICITUD_RETIRO_ID"=EXCLUDED."SOLICITUD_RETIRO_ID","LAST_SYNC_AT"=now(),"SYNC_SOURCE"='lamb_login_sync',"EXTERNAL_PAYLOAD_JSON"=EXCLUDED."EXTERNAL_PAYLOAD_JSON"`,
        [Number(c.id_curso_alumno), idPersona, Number(c.id_plan_programa || idPlanProg), idCarga, idDet, Number(c.id_tipo_tramite || 1), Number(c.id_tipo_condicion || 1), idPlanCurso, Number(c.promedio || 0), c.codigo || `${c.curso_codigo || idDet}-${estudiante.codigo_estudiante}`, String(c.estado || '1'), c.fecha_fin_curso || null, c.observacion || '', c.solicitud_retiro_id || null, JSON.stringify(c)])
    }
    await client.query('COMMIT')
    return { enabled:true, mirrored:true, total:courses.length }
  } catch (e) {
    await client.query('ROLLBACK').catch(()=>{})
    return { enabled:true, mirrored:false, error:e.message }
  } finally {
    client.release()
  }
}
async function applyWithdrawal(payload) {
  if (!enabled()) return { enabled:false }
  const courses = Array.isArray(payload?.cursos) ? payload.cursos : []
  if (!courses.length) return { enabled:true, updated:0 }
  const client = await getPool().connect()
  try {
    await client.query('BEGIN')
    for (const c of courses) {
      await client.query(`UPDATE "DAVID"."ACAD_CURSO_ALUMNO" SET "ESTADO"=$1,"FECHA_FIN_CURSO"=CURRENT_DATE,"OBSERVACION"=$2,"SOLICITUD_RETIRO_ID"=$3,"LAST_SYNC_AT"=now(),"SYNC_SOURCE"='lamb_withdrawal' WHERE "ID_CURSO_ALUMNO"=$4`, [payload.nuevo_estado, `Retiro procesado por solicitud ${payload.codigo_solicitud}`, payload.solicitud_id, c.id_curso_alumno])
    }
    await client.query(`INSERT INTO "LAMB"."ACADEMIC_SYNC_JOBS" ("SOLICITUD_ID","ENTIDAD","ACCION","ESTADO","PAYLOAD_JSON","SQL_PREVIEW","PROCESSED_AT") VALUES ($1,'DAVID.ACAD_CURSO_ALUMNO','UPDATE_RETIRO','local_postgres_actualizado',$2,$3,now())`, [payload.solicitud_id, payload, payload.sql_preview || null])
    await client.query('COMMIT')
    return { enabled:true, updated:courses.length }
  } catch (e) {
    await client.query('ROLLBACK').catch(()=>{})
    return { enabled:true, updated:0, error:e.message }
  } finally {
    client.release()
  }
}
async function health() {
  if (!enabled()) return { enabled:false }
  try {
    const r = await query('select now() as now')
    return { enabled:true, ok:true, now:r.rows[0].now }
  } catch (e) {
    return { enabled:true, ok:false, error:e.message }
  }
}
module.exports = { enabled, mirrorStudentFromSqlite, applyWithdrawal, health }
