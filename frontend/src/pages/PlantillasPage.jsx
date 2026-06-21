import { useEffect, useState } from 'react'
import { Plus, Search, Edit2, Trash2, Eye, Copy, Download, FileText } from 'lucide-react'
import { plantillasApi } from '../services/api'
import { Modal, ConfirmModal, Spinner, EmptyState, Field } from '../components/UI'
import DocumentViewer, { saveBlob } from '../components/DocumentViewer'

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

const TYPE_STYLE = { Certificado:'bg-blue-100 text-blue-700', Constancia:'bg-emerald-100 text-emerald-700', Diploma:'bg-purple-100 text-purple-700', Record:'bg-amber-100 text-amber-700' }

export default function PlantillasPage() {
  const [items, setItems] = useState([])
  const [loading, setLoad] = useState(true)
  const [buscar, setBuscar] = useState('')
  const [modal, setModal] = useState(null)
  const [del, setDel] = useState(null)
  const [viewer, setViewer] = useState(null)

  const fetch = () => { setLoad(true); plantillasApi.list({ buscar }).then(r=>setItems(r.data||[])).finally(()=>setLoad(false)) }
  useEffect(()=>{fetch()},[buscar])

  const download = async p => { const r = await plantillasApi.download(p.id); saveBlob(r.data, p.archivo || `${p.nombre}.txt`) }
  const copy = async p => { await plantillasApi.copy(p.id); fetch() }

  const copyTempLink = async p => {
    try {
      const r = await plantillasApi.token(p.id)
      const url = `${window.location.origin}${r.data.url}`
      await navigator.clipboard.writeText(url)
      alert('Enlace temporal de plantilla copiado')
    } catch(e) { alert(e?.response?.data?.message || 'No se pudo generar enlace temporal') }
  }

  return <div className="page animate-fade">
    <div className="card flex items-center justify-between flex-wrap gap-3"><div className="flex items-center gap-3"><div className="w-10 h-10 bg-navy-900 rounded-xl flex items-center justify-center text-white"><FileText size={18}/></div><div><h2 className="font-bold text-gray-800">Plantillas de Documento</h2><p className="text-xs text-gray-400">Crear, editar, copiar, visualizar y descargar plantillas oficiales</p></div></div><div className="flex items-center gap-2"><div className="relative"><Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/><input className="field pl-8 py-2 text-xs w-44" placeholder="Buscar plantilla…" value={buscar} onChange={e=>setBuscar(e.target.value)}/></div><button onClick={()=>setModal({})} className="btn-primary btn-sm"><Plus size={13}/> Nueva plantilla</button></div></div>
    {loading ? <div className="flex justify-center py-16"><Spinner size={36}/></div> : items.length===0 ? <EmptyState icon={<FileText size={36}/>} title="No hay plantillas" desc="Crea tu primera plantilla de documento." action={<button onClick={()=>setModal({})} className="btn-primary"><Plus size={14}/>Nueva</button>}/> : <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 stagger">{items.map(p => <div key={p.id} className="card hover:shadow-lift transition-all hover:-translate-y-0.5 group"><div className="flex items-start gap-3 mb-4"><div className="w-12 h-12 bg-gray-100 rounded-xl flex items-center justify-center text-2xl flex-shrink-0 group-hover:scale-105 transition-transform">📄</div><div className="flex-1 min-w-0"><div className="flex items-center gap-1.5 flex-wrap mb-0.5"><p className="font-bold text-gray-800 text-sm truncate">{p.nombre}</p><span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${TYPE_STYLE[p.tipo_documento]||'bg-gray-100 text-gray-600'}`}>{p.tipo_documento}</span></div><span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${p.activo?'bg-emerald-100 text-emerald-700':'bg-gray-100 text-gray-500'}`}>{p.activo?'Activa':'Inactiva'}</span></div></div><p className="text-xs text-gray-500 mb-3 line-clamp-2">{p.descripcion}</p><div className="grid grid-cols-2 gap-y-1.5 text-xs mb-4 p-3 bg-gray-50 rounded-xl"><div><span className="text-gray-400">Formato: </span><span className="font-semibold text-gray-700">{p.formato}</span></div><div><span className="text-gray-400">Tamaño: </span><span className="font-semibold text-gray-700">{p.tamano_kb} KB</span></div><div className="col-span-2"><span className="text-gray-400">Archivo: </span><span className="font-semibold text-gray-700">{p.archivo || (p.contenido?'Texto interno':'Sin archivo')}</span></div></div><div className="flex items-center gap-1 pt-3 border-t border-gray-100"><button onClick={()=>setModal(p)} className="flex-1 btn-primary btn-sm justify-center"><Edit2 size={12}/> Editar</button><button onClick={()=>setViewer({ id:p.id, nombre_archivo:p.archivo || `${p.nombre}.txt`, tipo_archivo:p.tipo_archivo || 'text/plain', storage_provider:p.storage_provider })} className="btn-icon bg-gray-100 text-gray-600 hover:bg-gray-200"><Eye size={13}/></button><button onClick={()=>copy(p)} className="btn-icon bg-gray-100 text-gray-600 hover:bg-gray-200"><Copy size={13}/></button><button title="Copiar enlace temporal" onClick={()=>copyTempLink(p)} className="btn-icon bg-slate-600 text-white hover:bg-slate-700"><Copy size={13}/></button><button onClick={()=>download(p)} className="btn-icon bg-gray-100 text-gray-600 hover:bg-gray-200"><Download size={13}/></button><button onClick={()=>setDel(p)} className="btn-icon bg-red-500 text-white hover:bg-red-600"><Trash2 size={13}/></button></div></div>)}</div>}
    <Modal open={!!modal} onClose={()=>setModal(null)} title={modal?.id?'Editar Plantilla':'Nueva Plantilla'} size="lg"><PlantillaForm item={modal?.id?modal:null} onSuccess={()=>{setModal(null);fetch()}}/></Modal>
    <ConfirmModal open={!!del} onClose={()=>setDel(null)} onConfirm={async()=>{await plantillasApi.remove(del.id);setDel(null);fetch()}} title="Desactivar plantilla" message={`¿Desactivar "${del?.nombre}"?`}/>
    <DocumentViewer open={!!viewer} file={viewer} onClose={()=>setViewer(null)} fetchBlob={plantillasApi.download} title="Visor de plantilla" />
  </div>
}

function PlantillaForm({ item, onSuccess }) {
  const [form, setForm] = useState(item || { nombre:'', descripcion:'', tipo_documento:'Certificado', formato:'HTML', contenido:'Por medio del presente documento, LAMB University deja constancia de la atención del trámite solicitado por {{nombre_completo}}, DNI {{dni}}, código {{codigo_estudiante}}, programa {{programa}}. Código: {{codigo_verificacion}}.', activo:1 })
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [vars, setVars] = useState([])
  useEffect(() => { plantillasApi.variables().then(r => setVars(r.data?.data || [])).catch(() => setVars([])) }, [])
  const submit = async () => {
    setBusy(true)
    try {
      const data = { ...form }
      if (file) { data.archivo = file.name; data.tipo_archivo = file.type || 'application/octet-stream'; data.data_base64 = await fileToBase64(file); data.formato = file.name.split('.').pop()?.toUpperCase() || data.formato }
      if (item?.id) await plantillasApi.update(item.id, data); else await plantillasApi.create(data)
      onSuccess()
    } catch(e) { alert(e?.response?.data?.message || 'No se pudo guardar la plantilla') }
    finally { setBusy(false) }
  }
  return <div className="space-y-4"><div className="grid grid-cols-2 gap-3"><Field label="Nombre" required><input className="field" value={form.nombre||''} onChange={e=>setForm({...form,nombre:e.target.value})}/></Field><Field label="Tipo"><select className="select" value={form.tipo_documento||'Certificado'} onChange={e=>setForm({...form,tipo_documento:e.target.value})}>{['Certificado','Constancia','Diploma','Record'].map(t=><option key={t}>{t}</option>)}</select></Field></div><Field label="Descripción"><textarea className="field resize-none h-16" value={form.descripcion||''} onChange={e=>setForm({...form,descripcion:e.target.value})}/></Field><Field label="Contenido editable / variables" hint="Usa las variables para demostrar generación dinámica de documentos."><textarea className="field resize-y h-40 font-mono text-xs" value={form.contenido||''} onChange={e=>setForm({...form,contenido:e.target.value})}/><div className="mt-2 flex flex-wrap gap-1.5">{vars.map(v => <button key={v.key} type="button" onClick={()=>setForm({...form,contenido:`${form.contenido||''} ${v.variable}`})} className="text-[10px] font-bold px-2 py-1 rounded-full bg-blue-50 text-blue-700 hover:bg-blue-100">{v.variable}</button>)}</div></Field><div className="grid grid-cols-2 gap-3"><Field label="Archivo base opcional"><input className="field" type="file" onChange={e=>setFile(e.target.files?.[0] || null)}/></Field><Field label="Estado"><select className="select" value={form.activo??1} onChange={e=>setForm({...form,activo:e.target.value})}><option value="1">Activa</option><option value="0">Inactiva</option></select></Field></div><button disabled={busy} onClick={submit} className="w-full btn-primary justify-center">{busy?'Guardando…':item?.id?'Guardar cambios':'Crear plantilla'}</button></div>
}
