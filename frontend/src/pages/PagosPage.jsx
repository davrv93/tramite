import { useEffect, useState } from 'react'
import { CreditCard, RefreshCw, Receipt, CheckCircle2, AlertCircle, Upload, Eye, Download, XCircle, Copy } from 'lucide-react'
import { pagosApi, uploadsApi, reportesApi } from '../services/api'
import { Spinner, EmptyState, Modal, Field } from '../components/UI'
import DocumentViewer, { saveBlob } from '../components/DocumentViewer'
import { useAuth } from '../context/AuthContext'

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

export default function PagosPage() {
  const { isStaff } = useAuth()
  const [rows, setRows] = useState([])
  const [meta, setMeta] = useState({ total: 0, monto_total: 0 })
  const [loading, setLoading] = useState(true)
  const [modal, setModal] = useState(null)
  const [viewer, setViewer] = useState(null)
  const [downloading, setDownloading] = useState(null)
  const [busy, setBusy] = useState(false)
  const [accionPago, setAccionPago] = useState(null)

  const fetch = () => {
    setLoading(true)
    pagosApi.list().then(r => { setRows(r.data.data || []); setMeta(r.data || {}) }).finally(() => setLoading(false))
  }
  useEffect(() => { fetch() }, [])

  const downloadAdjunto = async (id, name) => {
    setDownloading(id)
    try { const r = await uploadsApi.descargar(id); saveBlob(r.data, name || 'comprobante') }
    finally { setDownloading(null) }
  }


  const copyTempLink = async (id) => {
    try {
      const r = await uploadsApi.token(id)
      const url = `${window.location.origin}${r.data.url}`
      await navigator.clipboard.writeText(url)
      alert('Enlace temporal del comprobante copiado')
    } catch(e) { alert(e?.response?.data?.message || 'No se pudo generar enlace temporal') }
  }

  const exportarPagos = async () => { const r = await reportesApi.pagosExcel({}); saveBlob(r.data, 'pagos_lamb.xls') }

  const validar = async (row, accion, observacion = '') => {
    const obs = accion === 'validar' ? (observacion || 'Pago validado por Finanzas') : observacion
    setBusy(true)
    try {
      if (accion === 'validar') await pagosApi.validar(row.id, { monto_pagado: row.costo, metodo_pago: row.metodo_pago, observacion: obs })
      if (accion === 'observar') await pagosApi.observar(row.id, { observacion: obs })
      if (accion === 'rechazar') await pagosApi.rechazar(row.id, { observacion: obs })
      setAccionPago(null)
      fetch()
    } catch(e) { alert(e?.response?.data?.message || 'No se pudo actualizar el pago') }
    finally { setBusy(false) }
  }

  return (
    <div className="page animate-fade">
      <div className="card flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-gold-500 rounded-xl flex items-center justify-center text-white shadow-gold"><CreditCard size={18}/></div>
          <div><h2 className="font-bold text-slate-800">Pagos y comprobantes</h2><p className="text-xs text-slate-400">Carga de comprobantes y validación por Finanzas</p></div>
        </div>
        <div className="flex gap-2"><button onClick={exportarPagos} className="btn-ghost btn-sm"><Download size={13}/> Excel</button><button onClick={fetch} className="btn-ghost btn-sm"><RefreshCw size={13}/> Actualizar</button></div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Metric label="Por atender" value={meta.total || 0} icon={<AlertCircle size={18}/>} />
        <Metric label="Monto referencial" value={`S/ ${Number(meta.monto_total || 0).toFixed(2)}`} icon={<Receipt size={18}/>} />
        <Metric label="Canales" value="Tarjeta · QR · Boleta" icon={<CreditCard size={18}/>} />
      </div>

      <div className="card p-0 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between"><p className="font-bold text-slate-800 text-sm">Lista de pagos</p><span className="text-xs text-slate-400">Comprobante, visor y validación</span></div>
        {loading ? <div className="py-16"><Spinner size={36}/></div> : rows.length === 0 ? <EmptyState icon={<CheckCircle2 size={28}/>} title="No hay pagos pendientes" desc="Los trámites con costo aparecerán aquí." /> : (
          <div className="overflow-x-auto"><table className="w-full"><thead><tr>{['Código','Trámite','Estudiante','Monto','Estado','Comprobante','Acción'].map(h => <th key={h} className="tbl-head first:rounded-none last:rounded-none">{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">
            {rows.map(r => <tr key={r.id} className="hover:bg-primary-50/40 transition-colors">
              <td className="tbl-cell font-mono text-xs text-slate-500">{r.codigo_solicitud}</td><td className="tbl-cell text-sm font-semibold text-slate-700">{r.documento}</td>
              <td className="tbl-cell text-xs text-slate-500">{r.nombre} {r.apellidos}<br/><span className="text-[10px] text-slate-400">{r.codigo_estudiante}</span></td>
              <td className="tbl-cell text-sm font-black text-primary-800">S/ {Number(r.costo || 0).toFixed(2)}</td>
              <td className="tbl-cell"><span className={`badge capitalize ${r.estado_pago==='pagado'?'bg-emerald-100 text-emerald-700':r.estado_pago==='observado'?'bg-orange-100 text-orange-700':r.estado_pago==='rechazado'?'bg-red-100 text-red-700':'bg-amber-100 text-amber-700'}`}>{(r.estado_pago || 'pendiente').replace('_',' ')}</span></td>
              <td className="tbl-cell text-xs">{r.adjunto_pago_id ? <div className="flex gap-1 items-center"><span className="max-w-[140px] truncate">{r.adjunto_pago_nombre}</span><button className="btn-icon-sm bg-blue-500 text-white" onClick={()=>setViewer({ id:r.adjunto_pago_id, nombre_archivo:r.adjunto_pago_nombre, tipo_archivo:'application/pdf' })}><Eye size={11}/></button><button disabled={downloading===r.adjunto_pago_id} className="btn-icon-sm bg-cyan-500 text-white" onClick={()=>downloadAdjunto(r.adjunto_pago_id, r.adjunto_pago_nombre)}><Download size={11}/></button><button title="Copiar enlace temporal" className="btn-icon-sm bg-slate-600 text-white" onClick={()=>copyTempLink(r.adjunto_pago_id)}><Copy size={10}/></button></div> : 'Sin comprobante'}</td>
              <td className="tbl-cell"><div className="flex flex-wrap gap-1"><button onClick={()=>setModal(r)} className="btn-primary btn-sm"><Upload size={12}/> Comprobante</button>{isStaff && <><button disabled={busy} onClick={()=>setAccionPago({ row:r, accion:'validar' })} className="btn-teal btn-sm">Validar</button><button disabled={busy} onClick={()=>setAccionPago({ row:r, accion:'observar' })} className="btn-gold btn-sm">Observar</button><button disabled={busy} onClick={()=>setAccionPago({ row:r, accion:'rechazar' })} className="btn-danger btn-sm"><XCircle size={12}/></button></>}</div></td>
            </tr>)}
          </tbody></table></div>
        )}
      </div>
      <Modal open={!!modal} onClose={()=>setModal(null)} title="Subir comprobante de pago"><ComprobanteForm row={modal} onSuccess={()=>{setModal(null); fetch()}}/></Modal>
      <Modal open={!!accionPago} onClose={()=>setAccionPago(null)} title={accionPago?.accion === 'validar' ? 'Validar pago' : accionPago?.accion === 'observar' ? 'Observar pago' : 'Rechazar pago'}><PagoAccionForm data={accionPago} busy={busy} onSubmit={(obs)=>validar(accionPago.row, accionPago.accion, obs)} /></Modal>
      <DocumentViewer open={!!viewer} file={viewer} onClose={()=>setViewer(null)} fetchBlob={uploadsApi.descargar} title="Visor de comprobante" />
    </div>
  )
}

function ComprobanteForm({ row, onSuccess }) {
  const [f, setF] = useState({ metodo_pago: row?.metodo_pago || 'boleta', monto_pagado: row?.costo || 0, file: null })
  const [busy, setBusy] = useState(false)
  const [accionPago, setAccionPago] = useState(null)
  const submit = async () => {
    if (!f.file) return alert('Selecciona un comprobante PDF o imagen')
    setBusy(true)
    try {
      await pagosApi.comprobante(row.id, { metodo_pago:f.metodo_pago, monto_pagado:f.monto_pagado, nombre_archivo:f.file.name, tipo_archivo:f.file.type || 'application/octet-stream', data_base64: await fileToBase64(f.file) })
      onSuccess()
    } catch(e) { alert(e?.response?.data?.message || 'No se pudo subir el comprobante') }
    finally { setBusy(false) }
  }
  return <div className="space-y-4"><Field label="Método"><select className="select" value={f.metodo_pago} onChange={e=>setF({...f,metodo_pago:e.target.value})}>{['boleta','yape','qr','online','tarjeta'].map(x=><option key={x}>{x}</option>)}</select></Field><Field label="Monto"><input className="field" type="number" value={f.monto_pagado} onChange={e=>setF({...f,monto_pagado:e.target.value})}/></Field><Field label="Archivo"><input type="file" className="field" accept=".pdf,image/*" onChange={e=>setF({...f,file:e.target.files?.[0]})}/></Field><button disabled={busy} onClick={submit} className="w-full btn-primary justify-center">{busy?'Subiendo…':'Guardar comprobante'}</button></div>
}
function PagoAccionForm({ data, busy, onSubmit }) {
  const [obs,setObs] = useState(data?.accion === 'validar' ? 'Pago validado por Finanzas' : '')
  const required = data?.accion !== 'validar'
  return <div className="space-y-4"><p className="text-sm text-slate-600">Solicitud <b>{data?.row?.codigo_solicitud}</b> · {data?.row?.documento}</p><Field label="Observación" required={required}><textarea className="field min-h-[110px]" value={obs} onChange={e=>setObs(e.target.value)} placeholder="Describe la razón o sustento de la acción…"/></Field><button disabled={busy || (required && !obs.trim())} onClick={()=>onSubmit(obs)} className="w-full btn-primary justify-center">Confirmar acción</button></div>
}
function Metric({ label, value, icon }) { return <div className="card flex items-center justify-between gap-3"><div><p className="text-xs text-slate-500">{label}</p><p className="text-xl font-black text-primary-800 mt-1">{value}</p></div><div className="w-11 h-11 rounded-xl bg-gold-50 text-gold-600 flex items-center justify-center">{icon}</div></div> }
