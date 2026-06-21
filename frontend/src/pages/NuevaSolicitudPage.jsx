import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Check, Search, ChevronLeft, ChevronRight, Upload, X, CheckCircle2, Eye, Loader2, BookOpen, AlertTriangle } from 'lucide-react'
import { estudiantesApi, catalogoApi, solicitudesApi, uploadsApi } from '../services/api'
import { useAuth } from '../context/AuthContext'
import { Spinner } from '../components/UI'

const STEPS = [
  { n:1, label:'Alumno' },
  { n:2, label:'Trámite' },
  { n:3, label:'Datos / cursos' },
  { n:4, label:'Adjuntos' },
  { n:5, label:'Confirmar' },
]

const isRetiro = d => String(d?.codigo || '').toUpperCase().startsWith('RET-') || String(d?.nombre || '').toLowerCase().includes('retiro')
const retiroTipo = d => String(d?.codigo || '').toUpperCase().includes('DEF') ? 'retiro_definitivo' : String(d?.codigo || '').toUpperCase().includes('TEMP') ? 'retiro_temporal' : 'retiro_asignatura'

export default function NuevaSolicitudPage() {
  const navigate = useNavigate()
  const { user, estudiante: authEst, isStaff } = useAuth()
  const [step, setStep]       = useState(1)
  const [submitting, setSubm] = useState(false)
  const [submitted, setDone]  = useState(false)
  const [codigo, setCodigo]   = useState('')

  const [busqueda, setBusqueda]   = useState('')
  const [resultados, setRes]      = useState([])
  const [buscando, setBuscando]   = useState(false)
  const [estudiante, setEst]      = useState(null)

  const [categorias, setCats]     = useState([])
  const [docsSelec, setDocsSelec] = useState([])
  const [archivos, setArchivos]   = useState({})
  const [metodoPago, setMetodo]   = useState('tarjeta')
  const [tipoPago, setTipo]       = useState('online')
  const [boleta, setBoleta]       = useState(null)
  const [cursos, setCursos]       = useState([])
  const [selectedCursos, setSelectedCursos] = useState({})
  const [motivo, setMotivo]       = useState('')

  useEffect(() => { catalogoApi.categorias().then(r=>setCats(r.data||[]))} ,[])
  useEffect(() => {
    if (user?.rol === 'estudiante') {
      const load = async () => {
        try { const r = await estudiantesApi.me(); setEst(r.data || authEst || null) }
        catch { if (authEst) setEst(authEst) }
      }
      load()
    }
  }, [user?.rol])
  useEffect(() => {
    if (!estudiante?.id) return
    estudiantesApi.cursosMe(true).then(r=>setCursos(r.data||[])).catch(()=>setCursos([]))
  }, [estudiante?.id])

  const buscar = async () => {
    if (!busqueda.trim()) return
    setBuscando(true)
    try { const r = await estudiantesApi.buscar(busqueda); setRes(r.data||[]) }
    catch { setRes([]) } finally { setBuscando(false) }
  }

  const total = docsSelec.reduce((s,d)=>s+Number(d.costo||0),0)

  const fileToBase64 = file => new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',').pop())
    reader.onerror = reject
    reader.readAsDataURL(file)
  })

  const toggleDoc = doc => setDocsSelec(p => {
    const exists = p.find(d=>d.id===doc.id)
    if (exists) return p.filter(d=>d.id!==doc.id)
    // Para retiros académicos se recomienda una solicitud por vez para conservar trazabilidad Oracle.
    if (isRetiro(doc)) return [{...doc}]
    return [...p,doc]
  })

  const missingRequiredFiles = () => {
    const missing = []
    docsSelec.forEach(doc => {
      ;(doc.requisitos || []).forEach(req => {
        if (req.tipo !== 'automatico' && req.tipo !== 'seleccion_cursos' && Number(req.obligatorio) === 1) {
          const key = `${doc.id}_${req.id}`
          if (!archivos[key]) missing.push(`${doc.nombre}: ${req.nombre}`)
        }
      })
    })
    return missing
  }

  const selectedRetiroDoc = docsSelec.find(isRetiro)
  const cursosElegidos = cursos.filter(c => selectedCursos[c.id_curso_alumno])
  const needsCourses = selectedRetiroDoc && retiroTipo(selectedRetiroDoc) === 'retiro_asignatura'

  const canNext = () => {
    if (step===1) return !!estudiante
    if (step===2) return docsSelec.length>0
    if (step===3 && selectedRetiroDoc) return motivo.trim().length >= 10 && (!needsCourses || cursosElegidos.length > 0)
    if (step===4) return missingRequiredFiles().length === 0
    return true
  }

  const finalizar = async () => {
    if (!estudiante || docsSelec.length===0) return
    const faltan = missingRequiredFiles()
    if (faltan.length) { alert('Faltan adjuntos obligatorios:\n' + faltan.join('\n')); setStep(4); return }
    setSubm(true)
    try {
      const codigos = []
      for (const doc of docsSelec) {
        const isRet = isRetiro(doc)
        const tipoRet = isRet ? retiroTipo(doc) : null
        const cursosParaRetiro = isRet ? (tipoRet === 'retiro_asignatura' ? cursosElegidos : cursos) : []
        const datos = isRet ? {
          tipo_retiro: tipoRet,
          motivo,
          cursos_retiro: cursosParaRetiro.map(c => ({
            id_curso_alumno: c.id_curso_alumno,
            id_carga_curso: c.id_carga_curso,
            id_curso_detalle: c.id_curso_detalle,
            id_plan_curso: c.id_plan_curso,
            codigo: c.codigo,
            nombre: c.nombre,
            creditos: c.creditos,
            estado: c.estado,
          }))
        } : null
        const r = await solicitudesApi.create({
          estudiante_id: estudiante.id,
          documento_servicio_id: doc.id,
          tipo_solicitud: 'en_linea',
          monto_pagado: Number(doc.costo || 0),
          estado_pago: Number(doc.costo || 0) > 0 ? 'pendiente' : 'no_aplica',
          metodo_pago: Number(doc.costo || 0) > 0 ? (tipoPago === 'boleta' ? 'boleta' : metodoPago) : null,
          campus: estudiante.campus,
          comentario_general: isRet ? motivo : null,
          datos_json: datos,
          tipo_tramite_academico: tipoRet,
          cursos_retiro: cursosParaRetiro,
        })
        const solicitudId = r.data.id
        const codigoSol = r.data.codigo
        codigos.push(codigoSol)

        const entries = Object.entries(archivos).filter(([key]) => key.startsWith(`${doc.id}_`))
        for (const [key, file] of entries) {
          await uploadsApi.create({ solicitud_id: solicitudId, requisito_id: Number(key.split('_')[1]), nombre_archivo: file.name, tipo_archivo: file.type || 'application/pdf', data_base64: await fileToBase64(file) })
        }
        if (boleta && tipoPago === 'boleta') {
          await uploadsApi.create({ solicitud_id: solicitudId, requisito_id: null, nombre_archivo: `comprobante_${codigoSol}_${boleta.name}`, tipo_archivo: boleta.type || 'application/pdf', data_base64: await fileToBase64(boleta), categoria_adjunto: 'pago' })
        }
      }
      setCodigo(codigos.join(' · ')); setDone(true)
    } catch (e) { alert(e?.response?.data?.message || 'No se pudo registrar la solicitud.') }
    finally { setSubm(false) }
  }

  if (submitted) return <SuccessModal codigo={codigo} onView={()=>navigate('/mis-solicitudes')} onNew={()=>{setDone(false);setStep(1);setDocsSelec([]);setArchivos({});setBoleta(null);setMotivo('');setSelectedCursos({})}} />

  return (
    <div className="page animate-fade">
      <div className="card flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <button onClick={()=>navigate(-1)} className="w-9 h-9 bg-cyan-500 rounded-full flex items-center justify-center text-white hover:bg-cyan-600 transition-colors shadow-cyan"><ArrowLeft size={15}/></button>
          <div><h2 className="font-bold text-gray-800 text-sm">Nueva solicitud</h2><p className="text-xs text-gray-400">El sistema usa tu código institucional automáticamente</p></div>
        </div>
        {selectedRetiroDoc && <span className="px-3 py-1 rounded-full bg-amber-100 text-amber-700 text-xs font-bold">Trámite académico con sincronización</span>}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-4">
          <div className="card py-5"><div className="flex items-start">{STEPS.map(({ n, label }) => { const done=step>n, active=step===n; return <div key={n} className="flex items-start flex-1"><div className="flex flex-col items-center flex-1"><div className={done?'step-dot-done':active?'step-dot-active':'step-dot-pending'}>{done?<Check size={14}/>:n}</div><p className={`text-[10px] mt-2 text-center leading-tight max-w-[80px] hidden sm:block ${active?'text-navy-900 font-bold':done?'text-primary-600 font-medium':'text-gray-400'}`}>{label}</p></div>{n<5&&<div className={`flex-1 h-0.5 mt-4 mx-1 rounded-full ${done?'bg-cyan-400':'bg-gray-200'}`}/>}</div> })}</div></div>
          <div className="card min-h-[380px] animate-fade" key={step}>
            {step===1 && <StepPersonal isStudent={user?.rol==='estudiante'} busqueda={busqueda} setBusqueda={setBusqueda} resultados={resultados} buscando={buscando} onBuscar={buscar} estudiante={estudiante} setEst={e=>{setEst(e);setRes([])}}/>}
            {step===2 && <StepDocumentos categorias={categorias} selec={docsSelec} onToggle={toggleDoc}/>} 
            {step===3 && <StepDatos est={estudiante} docs={docsSelec} cursos={cursos} selectedCursos={selectedCursos} setSelectedCursos={setSelectedCursos} motivo={motivo} setMotivo={setMotivo}/>} 
            {step===4 && <StepAdjuntos docs={docsSelec} archivos={archivos} setArchivos={setArchivos} faltan={missingRequiredFiles()}/>} 
            {step===5 && <StepPago est={estudiante} docs={docsSelec} total={total} tipo={tipoPago} setTipo={setTipo} metodo={metodoPago} setMetodo={setMetodo} boleta={boleta} setBoleta={setBoleta} cursosElegidos={cursosElegidos} motivo={motivo}/>} 
          </div>
          <div className="flex justify-between">
            <button onClick={()=>setStep(s=>Math.max(1,s-1))} disabled={step===1} className="btn-ghost disabled:opacity-40"><ChevronLeft size={16}/> Atrás</button>
            {step<5 ? <button onClick={()=>setStep(s=>Math.min(5,s+1))} disabled={!canNext()} className="btn-cyan disabled:opacity-40">Siguiente <ChevronRight size={16}/></button> : <button onClick={finalizar} disabled={submitting} className="btn-primary bg-emerald-600 hover:bg-emerald-700">{submitting ? <><Loader2 size={15} className="animate-spin"/> Enviando…</> : <><CheckCircle2 size={15}/> Registrar solicitud</>}</button>}
          </div>
        </div>
        <Resumen estudiante={estudiante} docs={docsSelec} total={total} retiro={selectedRetiroDoc} cursos={cursosElegidos} motivo={motivo}/>
      </div>
    </div>
  )
}

function StepPersonal({ isStudent, busqueda, setBusqueda, resultados, buscando, onBuscar, estudiante, setEst }) {
  return <div><h3 className="font-bold text-gray-800 mb-4">Información del alumno</h3>{isStudent && <div className="mb-4 p-3 bg-cyan-50 border border-cyan-100 rounded-xl text-xs text-cyan-800">Tu solicitud se iniciará con tu código institucional. No necesitas buscarte manualmente.</div>}{!estudiante && !isStudent ? <><div className="flex gap-2 mb-4"><div className="relative flex-1"><Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400"/><input className="field pl-9" placeholder="Buscar por nombres, código o DNI…" value={busqueda} onChange={e=>setBusqueda(e.target.value)} onKeyDown={e=>e.key==='Enter'&&onBuscar()}/></div><button onClick={onBuscar} className="btn-primary">Buscar</button></div>{buscando ? <div className="flex justify-center py-8"><Spinner size={28}/></div> : resultados.length>0 ? <div className="space-y-2">{resultados.map(e=><AlumnoCard key={e.id} e={e} onSelect={()=>setEst(e)}/>)}</div> : <div className="flex flex-col items-center justify-center py-12 text-gray-300"><Search size={36} className="mb-3 opacity-50"/><p className="text-sm text-gray-400 font-medium">Busca al estudiante</p></div>}</> : estudiante ? <AlumnoBox estudiante={estudiante} canClear={!isStudent} onClear={()=>setEst(null)}/> : <div className="py-10 text-center text-gray-400"><Spinner/> Cargando tu ficha de estudiante…</div>}</div>
}
function AlumnoCard({ e, onSelect }) { return <div className="border-2 border-gray-200 hover:border-cyan-300 rounded-xl p-4"><div className="flex justify-between items-start gap-3"><div className="flex items-start gap-3"><div className="w-9 h-9 bg-cyan-500 rounded-full flex items-center justify-center text-white text-xs font-bold">{e.nombre?.[0]}{e.apellidos?.[0]}</div><div><p className="font-bold text-gray-800 text-sm">{e.nombre} {e.apellidos}</p><div className="flex flex-wrap gap-3 mt-1 text-xs text-gray-500"><span>🪪 {e.codigo_estudiante}</span><span>🎓 {e.programa}</span><span>📍 {e.campus}</span></div></div></div><button onClick={onSelect} className="btn-cyan btn-sm">Seleccionar</button></div></div> }
function AlumnoBox({ estudiante, canClear, onClear }) { return <div className="border-2 border-cyan-400 bg-cyan-50/30 rounded-xl p-5 relative">{canClear && <button onClick={onClear} className="absolute top-4 right-4 btn-icon bg-gray-100 text-gray-500 hover:bg-gray-200"><X size={14}/></button>}<div className="flex items-start gap-4"><div className="w-12 h-12 bg-cyan-500 rounded-full flex items-center justify-center text-white font-black text-base">{estudiante.nombre?.[0]}{estudiante.apellidos?.[0]}</div><div className="flex-1"><p className="font-black text-gray-800 text-base mb-3">{estudiante.nombre} {estudiante.apellidos}</p><div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-2 text-sm">{[['Código',estudiante.codigo_estudiante],['DNI',estudiante.dni],['Programa',estudiante.programa],['Campus',estudiante.campus],['Teléfono',estudiante.telefono],['Email',estudiante.email]].map(([k,v])=><div key={k}><span className="text-gray-400 text-xs">{k}: </span><span className="font-semibold text-gray-700 text-xs">{v||'—'}</span></div>)}</div></div></div></div> }

function StepDocumentos({ categorias, selec, onToggle }) { return <div><h3 className="font-bold text-gray-800 mb-1">Selección de trámite</h3><p className="text-xs text-gray-500 mb-4">Para retiro académico selecciona un solo trámite: definitivo, temporal o asignatura.</p><div className="space-y-5">{categorias.map(cat=><div key={cat.id}><p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2.5 flex items-center gap-2"><span className="w-4 h-px bg-gray-200 flex-1"/>{cat.nombre}<span className="w-4 h-px bg-gray-200 flex-1"/></p><div className="grid grid-cols-1 sm:grid-cols-2 gap-2">{(cat.documentos||[]).map(doc=>{const sel=!!selec.find(d=>d.id===doc.id); const ret=isRetiro(doc); return <label key={doc.id} className={`flex items-start gap-3 p-4 rounded-xl border-2 cursor-pointer transition-all ${sel?'border-cyan-400 bg-cyan-50/50 shadow-cyan':ret?'border-amber-200 hover:border-amber-400 bg-amber-50/20':'border-gray-200 hover:border-gray-300 hover:bg-gray-50/50'}`}><input type="checkbox" checked={sel} onChange={()=>onToggle({...doc,categoria:cat.nombre})} className="mt-0.5 w-4 h-4 accent-cyan-500 rounded"/><div className="flex-1 min-w-0"><p className={`text-sm font-semibold truncate ${sel?'text-cyan-700':'text-gray-700'}`}>{doc.nombre}</p><p className="text-[11px] text-gray-400 mt-0.5 line-clamp-2">{doc.descripcion}</p><div className="flex items-center gap-3 mt-1.5"><span className="text-primary-600 font-bold text-xs">S/ {Number(doc.costo).toFixed(2)}</span><span className="text-gray-400 text-[10px]">📅 {doc.dias_habiles} días hábiles</span>{ret && <span className="bg-amber-100 text-amber-700 rounded-full px-2 py-0.5 text-[10px] font-bold">Académico</span>}</div></div>{sel&&<Check size={16} className="text-cyan-500 mt-1"/>}</label>})}</div></div>)}</div></div> }

function StepDatos({ est, docs, cursos, selectedCursos, setSelectedCursos, motivo, setMotivo }) {
  const retiroDoc = docs.find(isRetiro)
  if (!retiroDoc) return <div><h3 className="font-bold text-gray-800 mb-4">Datos adicionales</h3>{docs.map(doc=><div key={doc.id} className="border border-gray-200 rounded-xl p-4"><p className="font-bold text-sm text-gray-800 mb-4 pb-2 border-b border-gray-100">{doc.nombre}</p><p className="text-xs text-gray-500">No requiere datos académicos adicionales. Las variables del documento se reemplazarán con tu ficha: nombre, DNI, código, programa, facultad y solicitud.</p></div>)}</div>
  const tipo = retiroTipo(retiroDoc)
  const selectCursos = tipo === 'retiro_asignatura'
  const toggle = id => setSelectedCursos(p=>({...p,[id]:!p[id]}))
  return <div><h3 className="font-bold text-gray-800 mb-2">Datos del retiro académico</h3><div className="p-3 bg-amber-50 border border-amber-100 rounded-xl text-xs text-amber-800 mb-4 flex gap-2"><AlertTriangle size={16}/>El Director de Escuela revisará el motivo; si acepta, Secretaría General procesa y el sistema actualiza los cursos en la tabla espejo académica.</div><label className="block text-xs font-bold text-gray-600 mb-1">Motivo del retiro</label><textarea className="field min-h-[110px] mb-4" value={motivo} onChange={e=>setMotivo(e.target.value)} placeholder="Describe el motivo. Mínimo 10 caracteres." />{selectCursos ? <><div className="flex items-center justify-between mb-2"><h4 className="font-bold text-gray-800 text-sm flex items-center gap-2"><BookOpen size={16}/> Selección de cursos</h4><span className="text-xs text-gray-400">{Object.values(selectedCursos).filter(Boolean).length} seleccionados</span></div><div className="space-y-2">{cursos.length?cursos.map(c=><label key={c.id_curso_alumno} className={`flex items-center gap-3 p-3 rounded-xl border-2 cursor-pointer ${selectedCursos[c.id_curso_alumno]?'border-cyan-400 bg-cyan-50':'border-gray-200 hover:border-gray-300'}`}><input type="checkbox" checked={!!selectedCursos[c.id_curso_alumno]} onChange={()=>toggle(c.id_curso_alumno)} className="accent-cyan-500"/><div className="flex-1"><p className="text-sm font-bold text-gray-800">{c.nombre}</p><p className="text-xs text-gray-500">{c.codigo} · {c.creditos} créditos · Grupo {c.grupo || '—'}</p></div><span className="text-[10px] bg-emerald-100 text-emerald-700 px-2 py-1 rounded-full font-bold">Activo</span></label>):<p className="text-sm text-gray-400 py-5 text-center">No se encontraron cursos activos para este alumno.</p>}</div></> : <div className="border border-gray-200 rounded-xl p-4"><p className="font-bold text-sm text-gray-800 mb-2">Cursos activos afectados</p><p className="text-xs text-gray-500 mb-3">Para retiro {tipo==='retiro_definitivo'?'definitivo':'temporal'}, el sistema considera todos los cursos activos del alumno.</p><div className="grid sm:grid-cols-2 gap-2">{cursos.map(c=><div key={c.id_curso_alumno} className="p-2 rounded-lg bg-gray-50 border border-gray-100 text-xs"><b>{c.codigo}</b> · {c.nombre}</div>)}</div></div>}</div>
}

function StepAdjuntos({ docs, archivos, setArchivos, faltan=[] }) { const handleFile=(k,f)=>{if(f)setArchivos(p=>({...p,[k]:f}))}; return <div><h3 className="font-bold text-gray-800 mb-1">Adjuntar documentos</h3>{faltan.length>0&&<div className="mb-4 p-3 bg-red-50 border border-red-100 rounded-xl text-xs text-red-700">Faltan adjuntos obligatorios: {faltan.join(' · ')}</div>}<div className="space-y-4">{docs.map(doc=><div key={doc.id} className="border border-gray-200 rounded-xl overflow-hidden"><div className="px-4 py-3 bg-navy-900"><p className="text-white text-sm font-bold">{doc.nombre}</p><p className="text-white/40 text-xs mt-0.5">Complete los requisitos requeridos</p></div><div className="p-4 space-y-3">{(doc.requisitos||[]).map(req=>{const key=`${doc.id}_${req.id}`; const file=archivos[key]; if(req.tipo==='seleccion_cursos') return <div key={req.id} className="flex items-center gap-2 p-3 bg-cyan-50 border border-cyan-100 rounded-xl text-xs text-cyan-700"><CheckCircle2 size={14}/> La selección de cursos se registró en el paso anterior</div>; return <div key={req.id}><div className="flex justify-between items-start mb-2"><div><p className="text-sm font-semibold text-gray-700">{req.nombre}</p><p className="text-xs text-gray-400">{req.descripcion}</p></div><span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ml-2 ${req.tipo==='automatico'?'bg-cyan-100 text-cyan-700':req.obligatorio?'bg-red-100 text-red-600':'bg-gray-100 text-gray-500'}`}>{req.tipo==='automatico'?'Automático':req.obligatorio?'Obligatorio':'Opcional'}</span></div>{req.tipo==='automatico'?<div className="flex items-center gap-2 p-3 bg-cyan-50 border border-cyan-100 rounded-xl text-xs text-cyan-700"><CheckCircle2 size={14}/> Se validará automáticamente</div>:file?<div className="flex items-center gap-3 p-3 bg-emerald-50 border border-emerald-200 rounded-xl"><CheckCircle2 size={16} className="text-emerald-500"/><div className="flex-1 min-w-0"><p className="text-xs font-semibold text-gray-700 truncate">{file.name}</p></div><button onClick={()=>setArchivos(p=>{const n={...p};delete n[key];return n})} className="btn-icon-sm bg-gray-200 text-gray-500"><X size={12}/></button></div>:<label className="flex flex-col items-center gap-2 p-5 border-2 border-dashed border-gray-200 rounded-xl cursor-pointer hover:border-cyan-400"><span className="btn-ghost btn-sm"><Upload size={12}/> Adjuntar archivo</span><input type="file" accept=".pdf,.jpg,.png" className="hidden" onChange={e=>handleFile(key,e.target.files[0])}/></label>}</div>})}</div></div>)}</div></div> }

function StepPago({ est, docs, total, tipo, setTipo, metodo, setMetodo, boleta, setBoleta, cursosElegidos, motivo }) { return <div><h3 className="font-bold text-gray-800 mb-4">Confirmar solicitud</h3>{est&&<div className="p-4 bg-gray-50 rounded-xl mb-4 border border-gray-100"><p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2.5">Alumno</p><div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-2 text-sm">{[['Nombre',`${est.nombre} ${est.apellidos}`],['DNI',est.dni],['Código',est.codigo_estudiante],['Correo',est.email]].map(([k,v])=><div key={k}><span className="text-xs text-gray-400">{k}: </span><span className="text-xs font-semibold text-gray-700">{v||'—'}</span></div>)}</div></div>}{motivo&&<div className="p-3 bg-amber-50 rounded-xl border border-amber-100 mb-4"><p className="text-xs font-bold text-amber-800">Motivo:</p><p className="text-xs text-amber-700 mt-1">{motivo}</p>{cursosElegidos.length>0&&<p className="text-xs text-amber-700 mt-2"><b>Cursos:</b> {cursosElegidos.map(c=>c.codigo).join(', ')}</p>}</div>}<div className="border-2 border-gray-200 rounded-xl overflow-hidden"><div className="flex border-b border-gray-200">{[['online','💳 Pago online'],['boleta','📄 Tengo una boleta']].map(([v,l])=><button key={v} onClick={()=>setTipo(v)} className={`flex-1 py-3 text-sm font-semibold border-b-2 ${tipo===v?'text-primary-600 border-cyan-500 bg-cyan-50/30':'text-gray-500 border-transparent'}`}>{l}</button>)}</div><div className="p-4">{tipo==='online'?<div className="space-y-2">{['tarjeta','qr','yape'].map(pm=><label key={pm} className={`flex items-center gap-3 p-3.5 rounded-xl border-2 cursor-pointer ${metodo===pm?'border-cyan-400 bg-cyan-50/30':'border-gray-200'}`}><input type="radio" name="metodo" checked={metodo===pm} onChange={()=>setMetodo(pm)} className="accent-cyan-500"/><span className="text-sm font-semibold capitalize">{pm}</span>{metodo===pm&&<Check size={15} className="text-cyan-500 ml-auto"/>}</label>)}</div>:<label className="flex flex-col items-center gap-3 p-8 border-2 border-dashed border-gray-200 rounded-xl cursor-pointer hover:border-cyan-400"><p className="text-xs text-gray-500 text-center">{boleta?boleta.name:'Adjunta tu boleta o factura'}</p><span className="btn-ghost btn-sm"><Upload size={12}/> Adjuntar archivo</span><input type="file" accept=".pdf,.jpg,.png" className="hidden" onChange={e=>setBoleta(e.target.files?.[0]||null)}/></label>}</div></div></div> }
function Resumen({ estudiante, docs, total, retiro, cursos, motivo }) { return <div className="space-y-4"><div className="card"><h4 className="text-sm font-bold text-gray-800 mb-4">Resumen</h4>{docs.length===0?<p className="text-xs text-gray-400 italic text-center py-4">Selecciona un trámite</p>:<div className="space-y-2 mb-4">{docs.map(d=><div key={d.id} className="flex justify-between items-start py-2 border-b border-gray-50"><div><p className="text-xs font-semibold text-gray-700">{d.nombre}</p><p className="text-[10px] text-gray-400">{d.categoria||'Académico'}</p></div><span className="text-xs font-bold">S/ {Number(d.costo).toFixed(2)}</span></div>)}</div>}<div className="bg-navy-900 rounded-xl px-4 py-3.5 flex justify-between items-center"><span className="text-white text-xs font-semibold">Total:</span><span className="text-white text-xl font-black">S/ {total.toFixed(2)}</span></div></div>{retiro&&<div className="card border-amber-100 bg-amber-50"><h4 className="font-bold text-amber-900 text-sm mb-2">Retiro académico</h4><p className="text-xs text-amber-800">Ruta: Director de Escuela → Secretaría General → sincronización académica.</p><p className="text-xs text-amber-800 mt-2"><b>Cursos seleccionados:</b> {cursos.length || (retiroTipo(retiro)==='retiro_asignatura'?0:'todos los activos')}</p>{motivo&&<p className="text-xs text-amber-800 mt-2 line-clamp-3"><b>Motivo:</b> {motivo}</p>}</div>}{estudiante&&<div className="card bg-navy-950 border-navy-900"><p className="text-white text-xs font-bold">{estudiante.nombre} {estudiante.apellidos}</p><p className="text-white/50 text-[10px]">{estudiante.codigo_estudiante} · {estudiante.programa}</p></div>}</div> }
function SuccessModal({ codigo, onView, onNew }) { return <div className="fixed inset-0 bg-navy-950/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"><div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-8 text-center animate-scale"><div className="w-18 h-18 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-5"><CheckCircle2 size={40} className="text-emerald-500"/></div><h3 className="text-xl font-black text-gray-800 mb-2">Solicitud enviada</h3>{codigo&&<p className="text-primary-600 font-bold text-sm mb-5 font-mono bg-cyan-50 px-4 py-2 rounded-full inline-block">{codigo}</p>}<div className="bg-blue-50 border border-blue-100 rounded-xl p-4 mb-6 text-left space-y-2"><p className="text-sm font-bold text-gray-700 mb-1">¿Qué sigue?</p><p className="text-xs text-gray-600">✓ Puedes dar seguimiento desde Mis Solicitudes.</p><p className="text-xs text-gray-600">✓ Los documentos finales reemplazarán variables como código, alumno, programa, cursos y motivo.</p></div><div className="flex gap-3"><button onClick={onView} className="flex-1 btn-primary justify-center"><Eye size={14}/> Ver</button><button onClick={onNew} className="flex-1 btn-ghost justify-center">Nueva</button></div></div></div> }
