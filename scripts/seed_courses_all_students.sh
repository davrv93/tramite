#!/usr/bin/env bash
set -euo pipefail

APP_DIR=${APP_DIR:-/home/ubuntu/apps/lamb-tramites}
cd "$APP_DIR"

echo "==> Sembrando cursos demo para todos los alumnos activos..."
echo "==> Esto crea/actualiza datos locales y luego sincroniza al espejo PostgreSQL si esta disponible."

if ! docker compose ps backend >/dev/null 2>&1; then
  echo "No se pudo acceder al servicio backend. Verifica que estes en la carpeta del proyecto y que Docker este levantado."
  exit 1
fi

docker compose exec -T backend node <<'NODE'
const Database = require('better-sqlite3')
const db = new Database(process.env.DB_PATH || '/data/lamb_tramites.sqlite')

db.pragma('foreign_keys = ON')

function tableExists(name) {
  return !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name)
}
function colExists(table, col) {
  return db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === col)
}
function addCol(table, col, def) {
  if (tableExists(table) && !colExists(table, col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`)
}
function now() { return new Date().toISOString() }

const must = ['usuarios','estudiantes','programas','persona','persona_natural','persona_natural_alumno','acad_programa_estudio','acad_plan_programa','acad_curso','acad_curso_detalle','acad_plan_curso','acad_carga_curso','acad_curso_alumno']
const missing = must.filter(t => !tableExists(t))
if (missing.length) {
  console.error('Faltan tablas. Primero inicia la app para crear el esquema:', missing.join(', '))
  process.exit(1)
}

for (const t of ['persona','persona_natural','persona_natural_alumno','acad_programa_estudio','acad_plan_programa','acad_curso','acad_curso_detalle','acad_plan_curso','acad_carga_curso','acad_curso_alumno']) {
  addCol(t, 'last_sync_at', 'TEXT')
  addCol(t, 'sync_source', 'TEXT')
  addCol(t, 'external_payload_json', 'TEXT')
}

const courses = [
  ['MAT101','Calculo I',4,2,2,2],
  ['INF201','Programacion II',4,2,2,2],
  ['INF305','Base de Datos',3,2,1,2],
  ['EST202','Estadistica Aplicada',3,2,1,2],
  ['INV210','Metodologia de la Investigacion',3,2,1,2],
  ['GES110','Gestion Universitaria',2,1,1,1]
]

const alumnos = db.prepare(`
  SELECT e.*, u.nombre, u.apellidos, u.email, COALESCE(u.dni, e.dni, '') AS dni_final,
         COALESCE(u.telefono, e.telefono, '') AS telefono_final,
         COALESCE(p.nombre, 'Programa academico') AS programa_nombre,
         COALESCE(p.codigo, 'PROG') AS programa_codigo
  FROM estudiantes e
  JOIN usuarios u ON u.id = e.usuario_id
  LEFT JOIN programas p ON p.id = e.programa_id
  WHERE COALESCE(u.activo, 1) = 1
  ORDER BY e.id
`).all()

if (!alumnos.length) {
  console.log('No hay alumnos activos en la tabla estudiantes.')
  process.exit(0)
}

const st = {
  persona: db.prepare(`INSERT INTO persona (id_persona,nombre,paterno,materno,codigo,last_sync_at,sync_source) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id_persona) DO UPDATE SET nombre=excluded.nombre,paterno=excluded.paterno,materno=excluded.materno,codigo=excluded.codigo,last_sync_at=excluded.last_sync_at,sync_source=excluded.sync_source`),
  pn: db.prepare(`INSERT INTO persona_natural (id_persona,num_documento,correo,correo_inst,celular,last_sync_at,sync_source) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id_persona) DO UPDATE SET num_documento=excluded.num_documento,correo=excluded.correo,correo_inst=excluded.correo_inst,celular=excluded.celular,last_sync_at=excluded.last_sync_at,sync_source=excluded.sync_source`),
  pna: db.prepare(`INSERT INTO persona_natural_alumno (id_persona,codigo_estudiante,id_plan_programa,estado,last_sync_at,sync_source) VALUES (?,?,?,?,?,?) ON CONFLICT(id_persona) DO UPDATE SET codigo_estudiante=excluded.codigo_estudiante,id_plan_programa=excluded.id_plan_programa,estado=excluded.estado,last_sync_at=excluded.last_sync_at,sync_source=excluded.sync_source`),
  prog: db.prepare(`INSERT INTO acad_programa_estudio (id_programa_estudio,nombre,nombre_corto,codigo,estado,last_sync_at,sync_source) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id_programa_estudio) DO UPDATE SET nombre=excluded.nombre,nombre_corto=excluded.nombre_corto,codigo=excluded.codigo,estado=excluded.estado,last_sync_at=excluded.last_sync_at,sync_source=excluded.sync_source`),
  pp: db.prepare(`INSERT INTO acad_plan_programa (id_plan_programa,id_plan,id_programa_estudio,total_creditos,estado,last_sync_at,sync_source) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id_plan_programa) DO UPDATE SET id_plan=excluded.id_plan,id_programa_estudio=excluded.id_programa_estudio,total_creditos=excluded.total_creditos,estado=excluded.estado,last_sync_at=excluded.last_sync_at,sync_source=excluded.sync_source`),
  curso: db.prepare(`INSERT INTO acad_curso (id_curso,nombre,codigo,estado,last_sync_at,sync_source) VALUES (?,?,?,?,?,?) ON CONFLICT(id_curso) DO UPDATE SET nombre=excluded.nombre,codigo=excluded.codigo,estado=excluded.estado,last_sync_at=excluded.last_sync_at,sync_source=excluded.sync_source`),
  det: db.prepare(`INSERT INTO acad_curso_detalle (id_curso_detalle,id_curso,credito,hp,ht,hnp,codigo,estado,last_sync_at,sync_source) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id_curso_detalle) DO UPDATE SET id_curso=excluded.id_curso,credito=excluded.credito,hp=excluded.hp,ht=excluded.ht,hnp=excluded.hnp,codigo=excluded.codigo,estado=excluded.estado,last_sync_at=excluded.last_sync_at,sync_source=excluded.sync_source`),
  pc: db.prepare(`INSERT INTO acad_plan_curso (id_plan_curso,id_plan,id_curso_detalle,ciclo,codigo,estado,last_sync_at,sync_source) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id_plan_curso) DO UPDATE SET id_plan=excluded.id_plan,id_curso_detalle=excluded.id_curso_detalle,ciclo=excluded.ciclo,codigo=excluded.codigo,estado=excluded.estado,last_sync_at=excluded.last_sync_at,sync_source=excluded.sync_source`),
  carga: db.prepare(`INSERT INTO acad_carga_curso (id_carga_curso,id_semestre_programa,id_curso_modo,id_curso_detalle,grupo,estado_curso,codigo,cerrado,disponible,last_sync_at,sync_source) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id_carga_curso) DO UPDATE SET id_semestre_programa=excluded.id_semestre_programa,id_curso_modo=excluded.id_curso_modo,id_curso_detalle=excluded.id_curso_detalle,grupo=excluded.grupo,estado_curso=excluded.estado_curso,codigo=excluded.codigo,cerrado=excluded.cerrado,disponible=excluded.disponible,last_sync_at=excluded.last_sync_at,sync_source=excluded.sync_source`),
  ca: db.prepare(`INSERT INTO acad_curso_alumno (id_curso_alumno,id_persona,estudiante_id,id_plan_programa,id_carga_curso,id_curso_detalle,id_tipo_tramite,id_tipo_condicion,id_plan_curso,promedio,codigo,estado,fecha_fin_curso,observacion,last_sync_at,sync_source,created_at,updated_at) VALUES (?,?,?,?,?,?,1,1,?,0,?,?,?,?,?,?,?,?) ON CONFLICT(id_curso_alumno) DO UPDATE SET id_persona=excluded.id_persona,estudiante_id=excluded.estudiante_id,id_plan_programa=excluded.id_plan_programa,id_carga_curso=excluded.id_carga_curso,id_curso_detalle=excluded.id_curso_detalle,id_plan_curso=excluded.id_plan_curso,codigo=excluded.codigo,estado=excluded.estado,fecha_fin_curso=excluded.fecha_fin_curso,observacion=excluded.observacion,last_sync_at=excluded.last_sync_at,sync_source=excluded.sync_source,updated_at=excluded.updated_at`)
}

let totalCursos = 0
const trx = db.transaction(() => {
  for (const e of alumnos) {
    const ts = now()
    const codigoAlumno = e.codigo_estudiante || `ALU${String(e.id).padStart(5,'0')}`
    const idPersona = 100000 + Number(e.id)
    const idPrograma = 2000 + Number(e.programa_id || 1)
    const idPlan = 100 + Number(e.programa_id || 1)
    const idPlanPrograma = 3000 + Number(e.programa_id || 1)
    const apellidos = String(e.apellidos || '').trim().split(/\s+/)
    const paterno = apellidos[0] || ''
    const materno = apellidos.slice(1).join(' ')

    st.persona.run(idPersona, e.nombre || 'Alumno', paterno, materno, codigoAlumno, ts, 'seed_courses_all_students')
    st.pn.run(idPersona, e.dni_final || '', e.email || '', e.email || '', e.telefono_final || '', ts, 'seed_courses_all_students')
    st.pna.run(idPersona, codigoAlumno, idPlanPrograma, '1', ts, 'seed_courses_all_students')
    st.prog.run(idPrograma, e.programa_nombre, e.programa_codigo, e.programa_codigo, '1', ts, 'seed_courses_all_students')
    st.pp.run(idPlanPrograma, idPlan, idPrograma, 220, '1', ts, 'seed_courses_all_students')

    courses.forEach((c, idx) => {
      const [cod, nom, credito, hp, ht, hnp] = c
      const idCurso = 4000 + idx
      const idDet = 5000 + idx
      const idPlanCurso = 6000 + idx
      const idCarga = 700000 + Number(e.id) * 100 + idx
      const idCursoAlumno = 900000 + Number(e.id) * 100 + idx
      const matCod = `${cod}-${codigoAlumno}`
      const grupo = String.fromCharCode(65 + (Number(e.id) % 3))

      st.curso.run(idCurso, nom, cod, '1', ts, 'seed_courses_all_students')
      st.det.run(idDet, idCurso, credito, hp, ht, hnp, cod, '1', ts, 'seed_courses_all_students')
      st.pc.run(idPlanCurso, idPlan, idDet, Number(e.ciclo || 1), cod, '1', ts, 'seed_courses_all_students')
      st.carga.run(idCarga, 20261, idPlanCurso, idDet, grupo, '1', matCod, 'N', '1', ts, 'seed_courses_all_students')

      const old = db.prepare('SELECT estado FROM acad_curso_alumno WHERE id_curso_alumno=?').get(idCursoAlumno)
      if (!old || process.env.REACTIVAR_CURSOS === '1') {
        st.ca.run(idCursoAlumno, idPersona, e.id, idPlanPrograma, idCarga, idDet, idPlanCurso, matCod, '1', null, 'Curso activo demo sincronizable', ts, 'seed_courses_all_students', ts, ts)
        totalCursos++
      }
    })
  }
})

trx()
console.log(`Alumnos procesados: ${alumnos.length}`)
console.log(`Cursos creados/reactivados: ${totalCursos}`)

const rows = db.prepare(`
  SELECT e.codigo_estudiante AS codigo, u.email, COUNT(ca.id_curso_alumno) AS cursos_activos
  FROM estudiantes e
  JOIN usuarios u ON u.id = e.usuario_id
  LEFT JOIN acad_curso_alumno ca ON ca.estudiante_id=e.id AND TRIM(COALESCE(ca.estado,''))='1'
  GROUP BY e.id, e.codigo_estudiante, u.email
  ORDER BY e.id
`).all()
console.table(rows)
NODE

if [ -x scripts/sync_app_to_postgres.sh ]; then
  echo "==> Sincronizando espejo PostgreSQL..."
  bash scripts/sync_app_to_postgres.sh || true
fi

echo "==> Verificacion PostgreSQL academica:"
set -a
[ -f .env ] && . ./.env
set +a

docker compose exec -T postgres psql \
  -U "${POSTGRES_USER:-lamb_user}" \
  -d "${POSTGRES_DB:-lamb_tramites}" \
  -c 'SELECT "ID_PERSONA", COUNT(*) AS cursos FROM "DAVID"."ACAD_CURSO_ALUMNO" GROUP BY "ID_PERSONA" ORDER BY "ID_PERSONA" LIMIT 20;' || true

echo "Listo. Los alumnos ya deben tener cursos para retiro de asignatura."
