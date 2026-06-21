import { useEffect, useMemo, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, HelpCircle, RefreshCw, CheckCircle2, Clock, Send, Paperclip, Eye, CheckCircle, XCircle, ShieldCheck, FileSignature, Download, AlertTriangle, Copy } from 'lucide-react'
import { solicitudesApi, firmasApi, uploadsApi, documentosEmitidosApi } from '../services/api'
import { StatusBadge, ProgressBar, Spinner, Modal, Field, Alert } from '../components/UI'
import DocumentViewer, { saveBlob } from '../components/DocumentViewer'


function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

const REQ_STYLE = {
  aprobado: 'bg-emerald-100 text-emerald-700',
  validado: 'bg-emerald-100 text-emerald-700',
  adjuntado: 'bg-blue-100 text-blue-700',
  pendiente: 'bg-amber-100 text-amber-700',
  observado: 'bg-orange-100 text-orange-700',
  rechazado: 'bg-red-100 text-red-700',
}

export default function DetalleSolicitudPage({ isAdmin = false }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [firmantes, setFirmantes] = useState([])
  const [loading, setLoading] = useState(true)
  const [accionando, setAccionando] = useState(false)
  const [comentario, setCom] = useState('')
  const [viewer, setViewer] = useState(null)
  const [downloading, setDownloading] = useState(null)
  const [emitidos, setEmitidos] = useState([])
  const [councilModal, setCouncilModal] = useState(null)
  const [signatureModal, setSignatureModal] = useState(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const [reqModal, setReqModal] = useState(null)
  const backPath = isAdmin ? '/admin/bandeja' : '/mis-solicitudes'

  const load = async () => {
    setLoading(true)
    try {
      const r = await solicitudesApi.get(id)
      setData(r.data)
      setEmitidos(r.data.documentos_emitidos || [])
      if (isAdmin) {
        const f = await firmasApi.list().catch(()=>({data:[]}))
        setFirmantes(f.data || [])
      }
    } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [id])

  const currentEtapa = useMemo(() => {
    const etapas = data?.etapas || []
    return etapas.find(e => !['aprobada','firmada','omitida'].includes(e.estado)) || etapas[etapas.length - 1]
  }, [data])

  const sendComment = async () => {
    if (!comentario.trim()) return
    await solicitudesApi.comentar(id, comentario.trim())
    setCom('')
    load()
  }

  const validarReq = async (req, estado='aprobado', observacion='') => {
    if (estado !== 'aprobado' && arguments.length < 3) return setReqModal({ req, estado })
    setAccionando(true)
    try { await solicitudesApi.validarRequisito(id, req.id, { estado, observacion }); setReqModal(null); await load() }
    catch(e) { alert(e?.response?.data?.message || 'No se pudo validar el requisito') }
    finally { setAccionando(false) }
  }

  const autoValidar = async () => {
    setAccionando(true)
    try { await solicitudesApi.autoValidar(id); await load() }
    catch(e) { alert(e?.response?.data?.message || 'No se pudo ejecutar validación automática') }
    finally { setAccionando(false) }
  }

  const aprobarEtapa = async (etapa=currentEtapa) => {
    if (!etapa) return
    if (etapa.tipo === 'consejo') return setCouncilModal(etapa)
    if (etapa.requiere_firma) return setSignatureModal({ etapa })
    setAccionando(true)
    try { await solicitudesApi.accionEtapa(id, etapa.id, { accion:'aprobar', observacion:'Aprobado desde panel operativo' }); await load() }
    catch(e) { alert(e?.response?.data?.message || 'No se pudo aprobar la etapa') }
    finally { setAccionando(false) }
  }

  const submitCouncil = async (payload) => {
    if (!payload.acta_numero?.trim()) return alert('Para consejo se requiere número de acta')
    setAccionando(true)
    try { await solicitudesApi.accionEtapa(id, councilModal.id, { accion:'aprobar', ...payload }); setCouncilModal(null); await load() }
    catch(e) { alert(e?.response?.data?.message || 'No se pudo registrar aprobación de consejo') }
    finally { setAccionando(false) }
  }

  const submitSignature = async (payload) => {
    const etapa = signatureModal?.etapa || currentEtapa
    if (!payload.firmante_id) return alert('Selecciona un firmante/VB configurado')
    setAccionando(true)
    try {
      if (etapa) await solicitudesApi.accionEtapa(id, etapa.id, { accion:'aprobar', firmante_id:payload.firmante_id, observacion:payload.observacion || 'Firma/VB aplicado desde panel formal' })
      else await solicitudesApi.firmar(id, { firmante_id:payload.firmante_id, tipo:payload.tipo || 'firma', observacion:payload.observacion })
      setSignatureModal(null); await load()
    } catch(e) { alert(e?.response?.data?.message || 'No se pudo aplicar firma/VB') }
    finally { setAccionando(false) }
  }

  const downloadAdjunto = async (a) => {
    setDownloading(a.id)
    try {
      const r = await uploadsApi.descargar(a.id)
      saveBlob(r.data, a.nombre_archivo)
    } catch (e) {
      alert(e?.response?.data?.message || 'No se pudo descargar el adjunto. Vuelve a iniciar sesión si corresponde.')
    } finally {
      setDownloading(null)
    }
  }


  const attachCommentFile = async (file) => {
    if (!file) return
    setAccionando(true)
    try {
      const contenido = comentario.trim() || `Adjunto de seguimiento: ${file.name}`
      const c = await solicitudesApi.comentar(id, contenido)
      await uploadsApi.create({ solicitud_id: Number(id), nombre_archivo: file.name, tipo_archivo: file.type || 'application/octet-stream', data_base64: await fileToBase64(file), categoria_adjunto:'comentario', comentario_id: c.data?.id || null })
      setCom('')
      await load()
    } catch(e) { alert(e?.response?.data?.message || 'No se pudo adjuntar el archivo al comentario') }
    finally { setAccionando(false) }
  }

  const generarDocumento = async () => {
    setAccionando(true)
    try { await solicitudesApi.generarDocumentoFinal(id, {}); await load(); alert('Documento final generado') }
    catch(e) { alert(e?.response?.data?.message || 'No se pudo generar documento final') }
    finally { setAccionando(false) }
  }

  const downloadEmitido = async (d) => {
    setDownloading(`doc-${d.id}`)
    try { const r = await documentosEmitidosApi.descargar(d.id); saveBlob(r.data, d.nombre_archivo) }
    finally { setDownloading(null) }
  }

  const aplicarFirmaManual = async () => {
    if (!firmantes.filter(f => f.activo).length) return alert('Primero configura firmantes en Admin > Configuración')
    setSignatureModal({ etapa: currentEtapa || null })
  }

  const copyTempLink = async (kind, item) => {
    try {
      const r = kind === 'emitido' ? await documentosEmitidosApi.token(item.id) : await uploadsApi.token(item.id)
      const url = `${window.location.origin}${r.data.url}`
      await navigator.clipboard.writeText(url)
      alert('Enlace temporal copiado. Expira según la configuración del token.')
    } catch(e) { alert(e?.response?.data?.message || 'No se pudo generar enlace temporal') }
  }

  if (loading) return <div className="flex items-center justify-center h-64"><Spinner size={36}/></div>
  if (!data) return <div className="p-6 text-center text-gray-500">Solicitud no encontrada</div>

  const { solicitud:s, historial=[], comentarios=[], requisitos=[], adjuntos=[], etapas=[], firmas=[], cursos_retiro=[], sync_jobs=[] } = data

  return (
    <div className="page animate-fade">
      <div className="card flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <button onClick={()=>navigate(backPath)} className="w-9 h-9 bg-cyan-500 rounded-full flex items-center justify-center text-white hover:bg-cyan-600 transition-colors shadow-cyan"><ArrowLeft size={15}/></button>
          <div>
            <h2 className="font-bold text-gray-800 text-sm">{s.codigo_solicitud} — {s.documento}</h2>
            <p className="text-xs text-gray-400">Detalle integral: requisitos, consejo, VB, firmas y adjuntos</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={()=>setHelpOpen(true)} className="btn-gold btn-sm"><HelpCircle size={13}/> Ayuda</button>
          <button onClick={load} className="btn-ghost btn-sm"><RefreshCw size={13}/></button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
        <div className="card">
          <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-4">Flujo de aprobación</h4>
          <div className="space-y-0">
            {(etapas.length ? etapas : []).map((etapa, i) => {
              const done = ['aprobada','firmada','omitida'].includes(etapa.estado)
              const active = currentEtapa?.id === etapa.id
              return (
                <div key={etapa.id || etapa.nombre} className="flex gap-3 pb-4 relative">
                  {i < etapas.length - 1 && <div className={`absolute left-3.5 top-7 w-0.5 h-full ${done?'bg-cyan-400':'bg-gray-100'} -translate-x-1/2 z-0`}/>} 
                  <div className={`z-10 flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold ${done ? 'bg-cyan-500 text-white shadow-cyan' : active ? 'bg-navy-900 text-white ring-4 ring-navy-100' : etapa.estado === 'rechazada' ? 'bg-red-500 text-white' : 'bg-gray-100 text-gray-400'}`}>
                    {done ? <CheckCircle2 size={13}/> : etapa.tipo === 'consejo' ? 'C' : etapa.tipo === 'firma' ? 'F' : etapa.tipo === 'vb' ? 'VB' : i+1}
                  </div>
                  <div className="flex-1 min-w-0 pt-0.5">
                    <p className={`text-xs font-semibold ${done||active?'text-gray-800':'text-gray-400'}`}>{etapa.nombre}</p>
                    <p className="text-[10px] text-gray-400 mt-0.5">{etapa.responsable || '—'} · {etapa.estado}</p>
                    {etapa.acta_numero && <p className="text-[10px] text-amber-700 mt-1">Acta: {etapa.acta_numero}</p>}
                  </div>
                </div>
              )
            })}
          </div>
          <div className="mt-2 pt-4 border-t border-gray-100"><p className="text-xs text-gray-500 mb-2 font-medium">Progreso general</p><ProgressBar value={s.progreso} height="h-2"/></div>
        </div>

        <div className="lg:col-span-2 space-y-4">
          <div className="card">
            <h3 className="text-sm font-bold text-gray-800 mb-4 flex items-center gap-2"><span className="w-6 h-6 bg-cyan-100 rounded-lg flex items-center justify-center text-primary-600 flex-shrink-0">👤</span>Información general</h3>
            <div className="grid grid-cols-3 gap-3 mb-4 p-3.5 bg-cyan-50/50 rounded-xl border border-cyan-100">
              <IB label="ID Trámite" value={s.codigo_solicitud} hl/><IB label="Fecha registro" value={s.created_at ? new Date(s.created_at).toLocaleDateString('es-PE') : '—'} hl/><IB label="Hora" value={s.created_at ? new Date(s.created_at).toLocaleTimeString('es-PE',{hour:'2-digit',minute:'2-digit'}) : '—'} hl/>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-3">
              <IB label="Nombres y Apellidos" value={`${s.nombre||''} ${s.apellidos||''}`}/><IB label="DNI" value={s.dni}/><IB label="Teléfono" value={s.telefono}/><IB label="Correo" value={s.email}/><IB label="Fecha estimada" value={s.fecha_estimada ? new Date(s.fecha_estimada).toLocaleDateString('es-PE') : '—'}/><IB label="Lugar de recojo" value={s.lugar_recojo || 'Oficina Central'}/>
            </div>
            <div className="mt-5 pt-4 border-t border-gray-100"><p className="text-xs text-gray-400 mb-1.5">Documento solicitado:</p><p className="text-primary-600 font-bold text-sm">{s.documento}</p><div className="flex flex-wrap gap-x-5 gap-y-1 mt-2"><Chip k="Programa" v={s.programa}/><Chip k="Plan" v={s.plan||'2025-1'}/><Chip k="Semestre" v={s.semestre||'2026-1'}/><Chip k="Ciclo" v={s.ciclo}/></div></div>
          </div>

          {cursos_retiro.length > 0 && <div className="card border-amber-100 bg-amber-50/50">
            <h4 className="text-xs font-bold text-amber-800 uppercase tracking-wide mb-3">📚 Cursos seleccionados para retiro</h4>
            <div className="space-y-2">{cursos_retiro.map(c => <div key={c.id} className="p-3 bg-white border border-amber-100 rounded-xl flex items-center justify-between gap-3"><div><p className="text-sm font-bold text-gray-800">{c.curso_nombre}</p><p className="text-xs text-gray-500">{c.curso_codigo} · {c.creditos} créditos · estado anterior {c.estado_anterior}</p></div><span className={`badge ${c.procesado ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>{c.procesado ? `Procesado ${c.estado_nuevo}` : 'Pendiente'}</span></div>)}</div>
            {sync_jobs.length > 0 && <div className="mt-4 p-3 bg-slate-900 text-white rounded-xl"><p className="text-xs font-bold mb-1">Última sincronización académica</p><p className="text-[11px] text-white/70">{sync_jobs[0].entidad} · {sync_jobs[0].accion} · {sync_jobs[0].estado}</p><pre className="text-[10px] whitespace-pre-wrap mt-2 bg-black/20 rounded-lg p-2 max-h-32 overflow-auto">{sync_jobs[0].sql_preview}</pre></div>}
          </div>}

          <div className="card">
            <div className="flex items-center justify-between gap-2 mb-3"><h4 className="text-xs font-bold text-gray-700 uppercase tracking-wide">📋 Requisitos</h4>{isAdmin && <button onClick={autoValidar} disabled={accionando} className="btn-ghost btn-sm"><ShieldCheck size={13}/> Auto-validar</button>}</div>
            <div className="space-y-2">
              {requisitos.map(req => (
                <div key={req.id} className="flex flex-wrap items-center gap-2.5 p-3 border border-gray-100 rounded-xl bg-gray-50/50">
                  {['aprobado','validado'].includes(req.estado_validacion) ? <CheckCircle2 size={15} className="text-emerald-500"/> : req.estado_validacion === 'rechazado' ? <XCircle size={15} className="text-red-500"/> : <Clock size={15} className="text-amber-400"/>}
                  <div className="flex-1 min-w-[180px]"><p className="text-sm text-gray-700 font-semibold">{req.nombre}</p><p className="text-[11px] text-gray-400">{req.descripcion}</p></div>
                  <span className={`badge ${REQ_STYLE[req.estado_validacion] || REQ_STYLE.pendiente}`}>{req.estado_validacion}</span>
                  {req.obligatorio ? <span className="text-[10px] bg-red-100 text-red-600 px-1.5 py-0.5 rounded-full font-semibold">Obligatorio</span> : <span className="text-[10px] bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded-full font-semibold">Opcional</span>}
                  <span className="text-[10px] bg-blue-50 text-blue-600 px-1.5 py-0.5 rounded-full font-semibold">Adjuntos: {req.adjuntos_count || 0}</span>
                  {isAdmin && <div className="flex gap-1 ml-auto"><button onClick={()=>validarReq(req,'aprobado')} className="btn-icon-sm bg-emerald-500 text-white"><CheckCircle size={11}/></button><button onClick={()=>validarReq(req,'observado')} className="btn-icon-sm bg-amber-500 text-white"><AlertTriangle size={11}/></button><button onClick={()=>validarReq(req,'rechazado')} className="btn-icon-sm bg-red-500 text-white"><XCircle size={11}/></button></div>}
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <h4 className="text-xs font-bold text-gray-700 uppercase tracking-wide mb-3">📎 Adjuntos</h4>
            {adjuntos.length === 0 ? <p className="text-sm text-gray-400 py-5 text-center">No hay adjuntos registrados.</p> : <div className="space-y-2">{adjuntos.map(a => <div key={a.id} className="flex items-center gap-3 p-3 bg-gray-50 border border-gray-100 rounded-xl"><div className="w-8 h-8 bg-red-500 rounded-lg flex items-center justify-center text-white text-[9px] font-black">PDF</div><div className="flex-1 min-w-0"><p className="text-xs font-semibold text-gray-700 truncate">{a.nombre_archivo}</p><p className="text-[10px] text-gray-400">{a.storage_provider || 'local'} · {(Number(a.tamano||0)/1024).toFixed(1)} KB</p></div><button title="Ver adjunto" onClick={()=>setViewer(a)} className="btn-icon-sm bg-blue-500 text-white"><Eye size={12}/></button><button title="Descargar sin perder sesión" onClick={()=>downloadAdjunto(a)} disabled={downloading===a.id} className="btn-icon-sm bg-cyan-500 text-white"><Download size={12}/></button><button title="Copiar enlace temporal" onClick={()=>copyTempLink('adjunto', a)} className="btn-icon-sm bg-slate-600 text-white"><Copy size={11}/></button></div>)}</div>}
          </div>

          <div className="card">
            <h4 className="text-sm font-bold text-gray-800 mb-1 flex items-center gap-2">💬 Comentarios <span className="text-gray-400 font-normal text-xs">(seguimiento)</span></h4>
            <div className="flex items-center gap-2 p-3 bg-gray-50 rounded-xl border border-gray-200 mb-4"><div className="w-7 h-7 bg-cyan-500 rounded-full flex items-center justify-center text-white text-[10px] font-bold">L</div><input value={comentario} onChange={e=>setCom(e.target.value)} onKeyDown={e=>e.key==='Enter'&&sendComment()} className="flex-1 text-sm bg-transparent outline-none placeholder-gray-400" placeholder="Ingresar un comentario…"/><label className="hover:text-gray-600 p-1 rounded-lg hover:bg-gray-200 transition-colors cursor-pointer"><Paperclip size={14}/><input type="file" className="hidden" onChange={e=>attachCommentFile(e.target.files?.[0])}/></label><button onClick={sendComment} className="hover:text-cyan-500 p-1 rounded-lg hover:bg-cyan-50 transition-colors"><Send size={14}/></button></div>
            <div className="space-y-3">{comentarios.map(c => <div key={c.id} className="flex gap-3"><div className="w-8 h-8 bg-navy-100 text-navy-700 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0">{c.nombre?.[0]}{c.apellidos?.[0]}</div><div className="flex-1 bg-gray-50 rounded-xl p-3"><div className="flex items-baseline gap-2 mb-1"><span className="text-xs font-bold text-gray-800">{c.nombre} {c.apellidos}</span><span className="text-[10px] text-gray-400">{c.cargo}</span><span className="text-[10px] text-gray-400 ml-auto">{new Date(c.created_at).toLocaleDateString('es-PE')}</span></div><p className="text-sm text-gray-600">{c.contenido}</p></div></div>)}</div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="card"><div className="flex justify-between items-center mb-3"><p className="text-xs font-bold text-gray-700 uppercase tracking-wide">Estado de Pago</p><span className={`badge ${s.estado_pago==='pagado'?'bg-emerald-100 text-emerald-700':'bg-amber-100 text-amber-700'}`}>{s.estado_pago==='pagado'?<><CheckCircle size={10}/> Pagado</>:<><Clock size={10}/> Pendiente</>}</span></div><p className="text-3xl font-black text-gray-900">S/ {Number(s.monto_pagado||s.costo||0).toFixed(2)}</p>{s.metodo_pago && <p className="text-xs text-gray-400 mt-1 capitalize">Vía {s.metodo_pago}</p>}</div>
          <div className="card space-y-3"><div className="flex justify-between items-center"><p className="text-xs font-bold text-gray-500 uppercase tracking-wide">Estado</p><StatusBadge estado={s.estado}/></div><div className="flex justify-between items-center"><p className="text-xs text-gray-500">Prioridad</p><span className={`text-xs font-bold ${s.prioridad==='urgente'?'text-red-500':s.prioridad==='alta'?'text-orange-500':'text-gray-600'}`}>{s.prioridad?.charAt(0).toUpperCase()+s.prioridad?.slice(1)}</span></div><div className="flex justify-between items-center"><p className="text-xs text-gray-500">Campus</p><span className="text-xs font-semibold text-gray-700">{s.campus}</span></div></div>

          <div className="card">
            <div className="flex items-center justify-between mb-3"><p className="text-xs font-bold text-gray-700 uppercase tracking-wide">Documentos emitidos</p>{isAdmin && <button onClick={generarDocumento} disabled={accionando} className="btn-primary btn-sm"><FileSignature size={13}/> Generar</button>}</div>
            {emitidos.length === 0 ? <p className="text-xs text-gray-400">Aún no se generó documento final.</p> : <div className="space-y-2">{emitidos.map(d => <div key={d.id} className="p-3 bg-blue-50 border border-blue-100 rounded-xl"><p className="text-xs font-bold text-blue-900 truncate">{d.nombre_archivo}</p><p className="text-[10px] text-blue-700">{d.codigo_verificacion}</p><div className="flex gap-1 mt-2"><button onClick={()=>setViewer({ ...d, id:d.id, nombre_archivo:d.nombre_archivo, tipo_archivo:d.tipo_archivo, _emitido:true })} className="btn-icon-sm bg-blue-500 text-white"><Eye size={11}/></button><button disabled={downloading===`doc-${d.id}`} onClick={()=>downloadEmitido(d)} className="btn-icon-sm bg-cyan-500 text-white"><Download size={11}/></button><button title="Copiar enlace temporal" onClick={()=>copyTempLink('emitido', d)} className="btn-icon-sm bg-slate-600 text-white"><Copy size={11}/></button></div></div>)}</div>}
          </div>

          <div className="card">
            <p className="text-xs font-bold text-gray-700 uppercase tracking-wide mb-3">Firmas / VB registrados</p>
            {firmas.length === 0 ? <p className="text-xs text-gray-400">Sin firmas aplicadas.</p> : <div className="space-y-2">{firmas.map(f => <div key={f.id} className="p-3 bg-emerald-50 border border-emerald-100 rounded-xl"><p className="text-xs font-bold text-emerald-800">{f.firmante_nombre}</p><p className="text-[10px] text-emerald-700">{f.tipo} · {f.codigo_verificacion}</p></div>)}</div>}
          </div>

          {isAdmin && <div className="card space-y-2"><p className="text-xs font-bold text-gray-700 uppercase tracking-wide mb-3">Acciones operativas</p>{currentEtapa && <div className="p-3 bg-cyan-50 border border-cyan-100 rounded-xl mb-3"><p className="text-xs text-cyan-700 font-bold">Etapa actual</p><p className="text-sm text-cyan-900 font-black">{currentEtapa.nombre}</p><p className="text-[10px] text-cyan-700">{currentEtapa.responsable} · {currentEtapa.tipo}</p></div>}<button onClick={()=>aprobarEtapa()} disabled={accionando || !currentEtapa} className="w-full btn-teal justify-center"><CheckCircle size={15}/> Aprobar etapa actual</button><button onClick={aplicarFirmaManual} disabled={accionando} className="w-full btn-primary justify-center"><FileSignature size={15}/> Aplicar VB/Firma</button><button onClick={async()=>{await solicitudesApi.updateEstado(id,{estado:'rechazada',observacion:'Rechazo administrativo'});load()}} disabled={accionando} className="w-full btn-danger justify-center"><XCircle size={15}/> Rechazar trámite</button></div>}
        </div>
      </div>
      <Modal open={!!councilModal} onClose={()=>setCouncilModal(null)} title="Aprobación formal de consejo" size="lg">
        <CouncilForm etapa={councilModal} loading={accionando} onSubmit={submitCouncil}/>
      </Modal>
      <Modal open={!!signatureModal} onClose={()=>setSignatureModal(null)} title="Aplicar VB / Firma formal" size="lg">
        <SignatureForm etapa={signatureModal?.etapa} firmantes={firmantes} loading={accionando} onSubmit={submitSignature}/>
      </Modal>
      <Modal open={helpOpen} onClose={()=>setHelpOpen(false)} title="Ayuda del detalle de solicitud" size="lg">
        <Alert type="info" title="Flujo operativo" message="Desde esta pantalla puedes validar requisitos, subsanar adjuntos, aprobar etapas, registrar actas de consejo, aplicar VB/firma, emitir el documento final y copiar enlaces temporales seguros."/>
        <div className="mt-4 text-sm text-gray-600 space-y-2"><p><b>Alumno:</b> puede revisar estado, descargar documentos y adjuntar evidencias.</p><p><b>Admin/área:</b> valida requisitos, observa, aprueba etapas y genera documentos finales.</p></div>
      </Modal>
      <Modal open={!!reqModal} onClose={()=>setReqModal(null)} title={reqModal?.estado === 'observado' ? 'Observar requisito' : 'Rechazar requisito'}>
        <RequisitoAccionForm data={reqModal} busy={accionando} onSubmit={(obs)=>validarReq(reqModal.req, reqModal.estado, obs)} />
      </Modal>
      <DocumentViewer open={!!viewer} file={viewer} onClose={()=>setViewer(null)} fetchBlob={viewer?._emitido ? documentosEmitidosApi.descargar : uploadsApi.descargar} title={viewer?._emitido ? 'Visor de documento emitido' : 'Visor de adjunto de requisito'} />
    </div>
  )
}

function CouncilForm({ etapa, onSubmit, loading }) {
  const [f, setF] = useState({ acta_numero:etapa?.acta_numero || '', acuerdo:etapa?.acuerdo || 'Aprobado por revisión colegiada', fecha_sesion:new Date().toISOString().slice(0,10), observacion:'' })
  return <div className="space-y-4"><Alert type="info" title={etapa?.nombre || 'Consejo'} message="Registra el sustento de aprobación colegiada. No modifica la estructura histórica de la solicitud; queda en etapa, historial y auditoría."/><div className="grid grid-cols-2 gap-3"><Field label="Número de acta" required><input className="field" value={f.acta_numero} onChange={e=>setF({...f,acta_numero:e.target.value})}/></Field><Field label="Fecha de sesión"><input type="date" className="field" value={f.fecha_sesion} onChange={e=>setF({...f,fecha_sesion:e.target.value})}/></Field></div><Field label="Acuerdo / resumen" required><textarea className="field h-28 resize-none" value={f.acuerdo} onChange={e=>setF({...f,acuerdo:e.target.value})}/></Field><Field label="Observación interna"><textarea className="field h-20 resize-none" value={f.observacion} onChange={e=>setF({...f,observacion:e.target.value})}/></Field><button disabled={loading} onClick={()=>onSubmit({...f, observacion:`${f.observacion || ''} Fecha sesión: ${f.fecha_sesion}`})} className="w-full btn-teal justify-center">{loading?'Registrando…':'Aprobar consejo'}</button></div>
}

function SignatureForm({ etapa, firmantes, onSubmit, loading }) {
  const activos = (firmantes || []).filter(f => Number(f.activo) === 1 || f.activo === true)
  const prefer = etapa?.tipo === 'vb' ? 'vb' : etapa?.tipo === 'consejo' ? 'consejo' : 'firma'
  const first = activos.find(f => f.tipo === prefer) || activos[0]
  const [f, setF] = useState({ firmante_id:first?.id || '', observacion:'VB/Firma aplicado formalmente desde panel', tipo:prefer })
  return <div className="space-y-4"><Alert type="info" title={etapa?.nombre || 'Firma manual'} message="Selecciona el firmante configurado. El sistema genera código de verificación y lo incluirá en el PDF emitido."/><Field label="Firmante / VB" required><select className="select" value={f.firmante_id} onChange={e=>setF({...f,firmante_id:e.target.value})}>{activos.map(x=><option key={x.id} value={x.id}>{x.nombre} · {x.cargo} · {x.tipo}</option>)}</select></Field><Field label="Observación"><textarea className="field h-24 resize-none" value={f.observacion} onChange={e=>setF({...f,observacion:e.target.value})}/></Field><button disabled={loading || !f.firmante_id} onClick={()=>onSubmit(f)} className="w-full btn-primary justify-center">{loading?'Aplicando…':'Aplicar VB/Firma'}</button></div>
}

function IB({ label, value, hl }) {
  return <div><p className="text-[10px] text-gray-400 mb-0.5 uppercase tracking-wide">{label}</p><p className={`text-sm font-semibold ${hl?'text-primary-600':'text-gray-700'}`}>{value||'—'}</p></div>
}
function Chip({ k, v }) { return <span className="text-xs text-gray-600"><span className="text-gray-400">{k}: </span><strong>{v}</strong></span> }


function RequisitoAccionForm({ data, busy, onSubmit }) {
  const [obs,setObs] = useState('')
  return <div className="space-y-4"><p className="text-sm text-gray-600">Requisito: <b>{data?.req?.nombre}</b></p><Field label="Observación" required><textarea className="field min-h-[120px]" value={obs} onChange={e=>setObs(e.target.value)} placeholder="Indica qué debe corregir o por qué se rechaza…"/></Field><button disabled={busy || !obs.trim()} onClick={()=>onSubmit(obs)} className="w-full btn-primary justify-center">Guardar observación</button></div>
}
