import { useEffect, useMemo, useState } from 'react'
import { Plus, Search, Edit2, Trash2, ChevronDown, ChevronUp, ArrowRight, CheckCircle2, RefreshCw, Upload, Download, FileText, Save, XCircle, Eye, Copy } from 'lucide-react'
import { catalogoApi } from '../services/api'
import { Modal, ConfirmModal, Spinner, Field, Alert } from '../components/UI'
import DocumentViewer, { saveBlob } from '../components/DocumentViewer'

const emptyCat = { nombre:'', descripcion:'', icono:'folder', activo:1, orden:0 }
const emptyDoc = { categoria_id:'', nombre:'', codigo:'', descripcion:'', costo:0, responsable:'', dias_habiles:5, activo:1 }
const emptyReq = { documento_servicio_id:'', nombre:'', descripcion:'', obligatorio:1, tipo:'manual', activo:1, orden:1 }
const emptyRuta = { documento_servicio_id:'', nombre:'', descripcion:'', tiempo_respuesta_dias:5, activo:1 }
const emptyEtapa = { orden:1, nombre:'', responsable:'', tipo:'revision', requiere_aprobacion:1, requiere_firma:0 }

function clsActive(v) { return Number(v) === 1 || v === true || v === '1' }
function yesNo(v) { return clsActive(v) ? 'Sí' : 'No' }
function money(v) { return Number(v || 0).toFixed(2) }
function kb(v) { return `${(Number(v || 0) / 1024).toFixed(1)} KB` }
function byName(a,b) { return String(a.nombre || '').localeCompare(String(b.nombre || '')) }

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

export default function CatalogoPage() {
  const [tab, setTab] = useState('categorias')
  const [cats, setCats] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [expCat, setExpCat] = useState(null)
  const [expDoc, setExpDoc] = useState(null)
  const [buscar, setBuscar] = useState('')
  const [modal, setModal] = useState(null)
  const [del, setDel] = useState(null)
  const [notice, setNotice] = useState(null)

  const fetchCatalog = async () => {
    setLoading(true)
    try {
      const r = await catalogoApi.categorias()
      setCats(Array.isArray(r.data) ? r.data : [])
    } catch (e) {
      setNotice({ type:'error', title:'No se pudo cargar el catálogo', message:e.response?.data?.message || e.message })
    } finally { setLoading(false) }
  }

  useEffect(() => { fetchCatalog() }, [])

  const docs = useMemo(() => cats.flatMap(c => (c.documentos || []).map(d => ({ ...d, categoria_nombre:c.nombre }))), [cats])
  const reqs = useMemo(() => docs.flatMap(d => (d.requisitos || []).map(r => ({ ...r, documento_nombre:d.nombre, documento_codigo:d.codigo, categoria_nombre:d.categoria_nombre }))), [docs])
  const rutas = useMemo(() => docs.flatMap(d => (d.rutas || []).map(r => ({ ...r, documento_nombre:d.nombre, documento_codigo:d.codigo, categoria_nombre:d.categoria_nombre }))), [docs])

  const filteredCats = useMemo(() => {
    const q = buscar.trim().toLowerCase()
    if (!q) return cats
    return cats.filter(c => String(c.nombre).toLowerCase().includes(q) || String(c.descripcion || '').toLowerCase().includes(q) || (c.documentos || []).some(d => String(d.nombre).toLowerCase().includes(q) || String(d.codigo || '').toLowerCase().includes(q)))
  }, [cats, buscar])
  const filteredReqs = useMemo(() => reqs.filter(r => !buscar || `${r.nombre} ${r.descripcion} ${r.documento_nombre} ${r.documento_codigo}`.toLowerCase().includes(buscar.toLowerCase())), [reqs, buscar])
  const filteredRutas = useMemo(() => rutas.filter(r => !buscar || `${r.nombre} ${r.descripcion} ${r.documento_nombre} ${r.documento_codigo}`.toLowerCase().includes(buscar.toLowerCase())), [rutas, buscar])

  const run = async (fn, okMessage) => {
    setSaving(true)
    try {
      const r = await fn()
      setNotice({ type:'success', title:okMessage || r.data?.message || 'Operación realizada' })
      setModal(null); setDel(null)
      await fetchCatalog()
    } catch (e) {
      setNotice({ type:'error', title:'No se pudo completar la operación', message:e.response?.data?.message || e.message })
    } finally { setSaving(false) }
  }

  const confirmDelete = async () => {
    if (!del) return
    const actions = {
      categoria: () => catalogoApi.eliminarCategoria(del.id),
      documento: () => catalogoApi.eliminarDocumento(del.id),
      requisito: () => catalogoApi.eliminarRequisito(del.id),
      ruta: () => catalogoApi.eliminarRuta(del.id),
      etapa: () => catalogoApi.eliminarEtapa(del.rutaId, del.id),
      archivo: () => catalogoApi.eliminarArchivo(del.id),
    }
    await run(actions[del.type], 'Eliminado correctamente')
  }

  const NUM_BG = ['bg-amber-500','bg-cyan-500','bg-blue-600','bg-purple-600','bg-emerald-500']

  return (
    <div className="page animate-fade">
      <div className="card flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-navy-900 rounded-xl flex items-center justify-center text-white">📚</div>
          <div>
            <h2 className="font-bold text-gray-800">Catálogo de Servicios</h2>
            <p className="text-xs text-gray-400">Categorías, documentos, requisitos, archivos y rutas de aprobación</p>
          </div>
        </div>
        <button onClick={fetchCatalog} className="btn-ghost btn-sm"><RefreshCw size={13}/> Actualizar</button>
      </div>

      {notice && <Alert type={notice.type} title={notice.title} message={notice.message}/>}      

      <div className="card p-0 overflow-hidden">
        <div className="flex border-b border-gray-100 overflow-x-auto">
          {[['categorias','≡  Categorías'],['requisitos','☰  Requisitos'],['rutas','⊱  Rutas']].map(([v,l]) => (
            <button key={v} onClick={()=>setTab(v)} className={`px-6 py-3.5 text-sm font-semibold transition-colors border-b-2 whitespace-nowrap ${tab===v?'text-primary-600 border-cyan-500 bg-cyan-50/30':'text-gray-500 border-transparent hover:text-gray-700 hover:bg-gray-50'}`}>
              {l}
            </button>
          ))}
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between flex-wrap gap-3 mb-5">
            <p className="text-sm font-bold text-gray-700">
              {tab === 'categorias' && 'Lista de categorías'}
              {tab === 'requisitos' && 'Lista de requisitos'}
              {tab === 'rutas' && 'Rutas de aprobación'}
              <span className="ml-2 text-xs font-normal text-gray-400 bg-gray-100 px-2 py-0.5 rounded-full">
                {(tab==='categorias' ? filteredCats.length : tab==='requisitos' ? filteredReqs.length : filteredRutas.length).toString().padStart(2,'0')}
              </span>
            </p>
            <div className="flex items-center gap-2 flex-wrap">
              <div className="relative">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/>
                <input className="field pl-8 py-2 text-xs w-56" placeholder="Buscar en catálogo…" value={buscar} onChange={e=>setBuscar(e.target.value)}/>
              </div>
              {tab==='categorias' && <button onClick={()=>setModal({ type:'categoria', data:emptyCat })} className="btn-primary btn-sm"><Plus size={13}/> Nueva categoría</button>}
              {tab==='requisitos' && <button onClick={()=>setModal({ type:'requisito', data:{ ...emptyReq, documento_servicio_id:docs[0]?.id || '' } })} className="btn-primary btn-sm"><Plus size={13}/> Nuevo requisito</button>}
              {tab==='rutas' && <button onClick={()=>setModal({ type:'ruta', data:{ ...emptyRuta, documento_servicio_id:docs[0]?.id || '' } })} className="btn-primary btn-sm"><Plus size={13}/> Nueva ruta</button>}
            </div>
          </div>

          {loading ? <div className="flex justify-center py-10"><Spinner size={32}/></div> : (
            <>
              {tab==='categorias' && (
                <div className="space-y-3">
                  {filteredCats.map((cat, idx) => (
                    <div key={cat.id} className="border-2 border-gray-100 hover:border-gray-200 rounded-2xl overflow-hidden transition-colors bg-white">
                      <div className="flex items-center gap-3 px-4 py-4 bg-gray-50/50">
                        <div className={`w-9 h-9 ${NUM_BG[idx%NUM_BG.length]} rounded-full flex items-center justify-center text-white text-xs font-black flex-shrink-0`}>{String(idx+1).padStart(2,'0')}</div>
                        <div className="w-9 h-9 bg-navy-900 rounded-xl flex items-center justify-center text-white flex-shrink-0">📁</div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-gray-800">{cat.nombre}</span>
                            <span className="text-gray-500 text-xs hidden sm:block truncate">— {cat.descripcion}</span>
                          </div>
                          <div className="flex gap-2 mt-1 flex-wrap">
                            <span className={`text-[10px] ${clsActive(cat.activo)?'bg-emerald-100 text-emerald-700':'bg-red-100 text-red-600'} font-semibold px-2 py-0.5 rounded-full`}>{clsActive(cat.activo)?'Activo':'Inactivo'}</span>
                            <span className="text-[10px] bg-blue-100 text-blue-700 font-semibold px-2 py-0.5 rounded-full">{cat.documentos?.length||0} documentos</span>
                            <span className="text-[10px] bg-slate-100 text-slate-600 font-semibold px-2 py-0.5 rounded-full">{cat.archivos?.length||0} archivos</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          <button onClick={()=>setModal({ type:'documento', data:{ ...emptyDoc, categoria_id:cat.id } })} className="btn-ghost btn-sm hidden sm:flex"><Plus size={12}/> Documento</button>
                          <button onClick={()=>setModal({ type:'archivo', entity:{ tipo:'categoria', id:cat.id, nombre:cat.nombre } })} className="btn-icon bg-cyan-500 text-white hover:bg-cyan-600"><Upload size={13}/></button>
                          <button onClick={()=>setModal({ type:'categoria', id:cat.id, data:{ ...emptyCat, ...cat } })} className="btn-icon bg-amber-500 text-white hover:bg-amber-600"><Edit2 size={13}/></button>
                          <button onClick={()=>setDel({type:'categoria',id:cat.id,nombre:cat.nombre})} className="btn-icon bg-red-500 text-white hover:bg-red-600"><Trash2 size={13}/></button>
                          <button onClick={()=>setExpCat(expCat===cat.id?null:cat.id)} className="btn-icon bg-gray-200 text-gray-600 hover:bg-gray-300">{expCat===cat.id?<ChevronUp size={14}/>:<ChevronDown size={14}/>}</button>
                        </div>
                      </div>

                      {expCat===cat.id && (
                        <div className="px-4 pb-4 pt-3 space-y-3 border-t border-gray-100 bg-white animate-fade">
                          <ArchivosList archivos={cat.archivos || []} onDelete={a=>setDel({ type:'archivo', id:a.id, nombre:a.nombre_archivo })}/>

                          {(cat.documentos||[]).map(doc => (
                            <div key={doc.id} className="border border-gray-200 rounded-xl overflow-hidden">
                              <div className="flex items-center gap-3 px-4 py-3 bg-white">
                                <span className="text-gray-400 flex-shrink-0">📄</span>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-bold text-gray-800 text-sm">{doc.nombre}</span>
                                    <span className="text-xs text-gray-500">{doc.codigo}</span>
                                    <span className="text-xs font-bold text-primary-600">S/ {money(doc.costo)}</span>
                                    <span className="text-xs text-gray-500 hidden sm:inline">{doc.responsable}</span>
                                    <span className={`text-[10px] ${clsActive(doc.activo)?'bg-emerald-100 text-emerald-700':'bg-red-100 text-red-600'} px-2 py-0.5 rounded-full font-semibold`}>{clsActive(doc.activo)?'Activo':'Inactivo'}</span>
                                  </div>
                                  <p className="text-[11px] text-gray-400 truncate">{doc.descripcion}</p>
                                </div>
                                <div className="flex gap-1 flex-shrink-0">
                                  <button onClick={()=>setModal({ type:'archivo', entity:{ tipo:'documento', id:doc.id, nombre:doc.nombre } })} className="btn-icon-sm bg-cyan-500 text-white hover:bg-cyan-600"><Upload size={11}/></button>
                                  <button onClick={()=>setModal({ type:'requisito', data:{ ...emptyReq, documento_servicio_id:doc.id, orden:(doc.requisitos?.length || 0)+1 } })} className="btn-icon-sm bg-blue-500 text-white hover:bg-blue-600"><Plus size={11}/></button>
                                  <button onClick={()=>setModal({ type:'documento', id:doc.id, data:{ ...emptyDoc, ...doc } })} className="btn-icon-sm bg-amber-500 text-white hover:bg-amber-600"><Edit2 size={11}/></button>
                                  <button onClick={()=>setDel({type:'documento',id:doc.id,nombre:doc.nombre})} className="btn-icon-sm bg-red-500 text-white hover:bg-red-600"><Trash2 size={11}/></button>
                                  <button onClick={()=>setExpDoc(expDoc===doc.id?null:doc.id)} className="btn-icon-sm bg-gray-200 text-gray-600 hover:bg-gray-300">{expDoc===doc.id?<ChevronUp size={11}/>:<ChevronDown size={11}/>}</button>
                                </div>
                              </div>

                              {expDoc===doc.id && (
                                <div className="px-4 pb-4 pt-3 border-t border-gray-100 space-y-4 bg-gray-50/30 animate-fade">
                                  <section>
                                    <div className="flex items-center justify-between mb-2">
                                      <div><p className="text-xs font-bold text-gray-700">Archivos del documento</p><p className="text-[10px] text-gray-400">Plantillas, modelos, anexos o instructivos visibles desde MinIO.</p></div>
                                      <button onClick={()=>setModal({ type:'archivo', entity:{ tipo:'documento', id:doc.id, nombre:doc.nombre } })} className="btn-ghost btn-sm"><Upload size={12}/> Subir archivo</button>
                                    </div>
                                    <ArchivosList archivos={doc.archivos || []} onDelete={a=>setDel({ type:'archivo', id:a.id, nombre:a.nombre_archivo })}/>
                                  </section>

                                  <section>
                                    <div className="flex items-center justify-between mb-2">
                                      <div><p className="text-xs font-bold text-gray-700">Requisitos</p><p className="text-[10px] text-gray-400">{doc.requisitos?.length || 0} total · {(doc.requisitos||[]).filter(r=>clsActive(r.obligatorio)).length} obligatorios</p></div>
                                      <button onClick={()=>setModal({ type:'requisito', data:{ ...emptyReq, documento_servicio_id:doc.id, orden:(doc.requisitos?.length || 0)+1 } })} className="btn-ghost btn-sm"><Plus size={12}/> Requisito</button>
                                    </div>
                                    <div className="bg-white rounded-xl border border-gray-100 divide-y divide-gray-50">
                                      {(doc.requisitos || []).sort((a,b)=>(a.orden||0)-(b.orden||0)).map((r,ri)=>(
                                        <div key={r.id} className="px-3 py-2.5 text-xs">
                                          <div className="flex items-center gap-2.5">
                                            <span className="text-gray-400 w-4 text-center font-mono">{ri+1}.</span>
                                            <span className="flex-1 text-gray-700 font-semibold">{r.nombre}</span>
                                            <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${r.tipo==='automatico'?'bg-cyan-100 text-primary-600':clsActive(r.obligatorio)?'bg-red-100 text-red-600':'bg-gray-100 text-gray-500'}`}>{r.tipo==='automatico'?'Auto':clsActive(r.obligatorio)?'Req.':'Opt.'}</span>
                                            <button onClick={()=>setModal({ type:'archivo', entity:{ tipo:'requisito', id:r.id, nombre:r.nombre } })} className="btn-icon-sm bg-cyan-500 text-white"><Upload size={10}/></button>
                                            <button onClick={()=>setModal({ type:'requisito', id:r.id, data:{ ...emptyReq, ...r } })} className="btn-icon-sm bg-amber-500 text-white"><Edit2 size={10}/></button>
                                            <button onClick={()=>setDel({ type:'requisito', id:r.id, nombre:r.nombre })} className="btn-icon-sm bg-red-500 text-white"><Trash2 size={10}/></button>
                                          </div>
                                          <ArchivosList compact archivos={r.archivos || []} onDelete={a=>setDel({ type:'archivo', id:a.id, nombre:a.nombre_archivo })}/>
                                        </div>
                                      ))}
                                      {!doc.requisitos?.length && <p className="text-xs text-gray-400 text-center py-4">No hay requisitos registrados.</p>}
                                    </div>
                                  </section>

                                  <section>
                                    <div className="flex items-center justify-between mb-2">
                                      <div><p className="text-xs font-bold text-gray-700">Rutas de aprobación</p><p className="text-[10px] text-gray-400">Recepción, validación, VB, consejo, firma y entrega.</p></div>
                                      <button onClick={()=>setModal({ type:'ruta', data:{ ...emptyRuta, documento_servicio_id:doc.id, nombre:`Ruta ${doc.nombre}` } })} className="btn-ghost btn-sm"><Plus size={12}/> Ruta</button>
                                    </div>
                                    <div className="space-y-3">
                                      {(doc.rutas || []).map(ruta => <RutaCard key={ruta.id} ruta={ruta} setModal={setModal} setDel={setDel}/>) }
                                      {!doc.rutas?.length && <p className="text-xs text-gray-400 text-center py-4 bg-white rounded-xl border border-gray-100">No hay rutas registradas.</p>}
                                    </div>
                                  </section>
                                </div>
                              )}
                            </div>
                          ))}
                          {!cat.documentos?.length && <p className="text-xs text-gray-400 text-center py-4">No hay documentos en esta categoría</p>}
                        </div>
                      )}
                    </div>
                  ))}
                  {!filteredCats.length && <p className="text-sm text-gray-400 text-center py-10">No hay categorías que coincidan con la búsqueda.</p>}
                </div>
              )}

              {tab==='requisitos' && <RequisitosTable reqs={filteredReqs} setModal={setModal} setDel={setDel}/>}              
              {tab==='rutas' && <RutasTable rutas={filteredRutas} setModal={setModal} setDel={setDel}/>}              
            </>
          )}
        </div>
      </div>

      <CatalogModal modal={modal} setModal={setModal} cats={cats} docs={docs} saving={saving} run={run}/>
      <ConfirmModal open={!!del} onClose={()=>setDel(null)} onConfirm={confirmDelete} loading={saving} title="Confirmar eliminación" message={`¿Eliminar "${del?.nombre || ''}"? En registros usados por solicitudes se desactivará para no romper el historial.`}/>
    </div>
  )
}

function ArchivosList({ archivos, onDelete, compact=false }) {
  const [viewer, setViewer] = useState(null)
  const [downloading, setDownloading] = useState(null)

  const downloadFile = async (a) => {
    setDownloading(a.id)
    try {
      const r = await catalogoApi.descargarArchivo(a.id)
      saveBlob(r.data, a.nombre_archivo)
    } catch (e) {
      alert(e?.response?.data?.message || 'No se pudo descargar el archivo. Vuelve a iniciar sesión si corresponde.')
    } finally {
      setDownloading(null)
    }
  }

  const copyTempLink = async (a) => {
    try {
      const r = await catalogoApi.tokenArchivo(a.id)
      const url = `${window.location.origin}${r.data.url}`
      await navigator.clipboard.writeText(url)
      alert('Enlace temporal copiado al portapapeles')
    } catch (e) {
      alert(e?.response?.data?.message || 'No se pudo generar enlace temporal')
    }
  }

  if (!archivos?.length) return compact ? null : <p className="text-xs text-gray-400 bg-white border border-dashed border-gray-200 rounded-xl py-3 text-center">Sin archivos registrados.</p>
  return (
    <>
      <div className={compact ? 'mt-2 ml-7 space-y-1.5' : 'space-y-2'}>
        {archivos.map(a => (
          <div key={a.id} className={`flex items-center gap-2 bg-white border border-gray-100 rounded-xl ${compact?'px-2 py-1.5':'px-3 py-2.5'}`}>
            <div className="w-8 h-8 bg-slate-100 rounded-lg flex items-center justify-center text-slate-500"><FileText size={14}/></div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-gray-700 truncate">{a.nombre_archivo}</p>
              <p className="text-[10px] text-gray-400 truncate">{a.storage_provider || 'local'} · {kb(a.tamano)} {a.descripcion ? `· ${a.descripcion}` : ''}</p>
            </div>
            <button title="Ver documento" onClick={()=>setViewer(a)} className="btn-icon-sm bg-blue-500 text-white"><Eye size={11}/></button>
            <button title="Descargar sin perder sesión" onClick={()=>downloadFile(a)} disabled={downloading===a.id} className="btn-icon-sm bg-cyan-500 text-white"><Download size={11}/></button><button title="Copiar enlace temporal" onClick={()=>copyTempLink(a)} className="btn-icon-sm bg-slate-600 text-white"><Copy size={10}/></button>
            <button onClick={()=>onDelete(a)} className="btn-icon-sm bg-red-500 text-white"><Trash2 size={11}/></button>
          </div>
        ))}
      </div>
      <DocumentViewer open={!!viewer} file={viewer} onClose={()=>setViewer(null)} fetchBlob={catalogoApi.descargarArchivo} title="Visor de archivo de catálogo" />
    </>
  )
}

function RutaCard({ ruta, setModal, setDel }) {
  return (
    <div className="bg-white rounded-xl border border-gray-100 p-3">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div>
          <p className="text-xs font-bold text-gray-700">{ruta.nombre}</p>
          <p className="text-[10px] text-gray-400">{ruta.total_etapas || ruta.etapas?.length || 0} etapas · {ruta.aprobaciones_requeridas || 0} aprobaciones · {ruta.tiempo_respuesta_dias || 0} días</p>
        </div>
        <div className="flex gap-1">
          <button onClick={()=>setModal({ type:'archivo', entity:{ tipo:'ruta', id:ruta.id, nombre:ruta.nombre } })} className="btn-icon-sm bg-cyan-500 text-white"><Upload size={11}/></button>
          <button onClick={()=>setModal({ type:'etapa', rutaId:ruta.id, data:{ ...emptyEtapa, orden:(ruta.etapas?.length || 0)+1 } })} className="btn-icon-sm bg-blue-500 text-white"><Plus size={11}/></button>
          <button onClick={()=>setModal({ type:'ruta', id:ruta.id, data:{ ...emptyRuta, ...ruta } })} className="btn-icon-sm bg-amber-500 text-white"><Edit2 size={11}/></button>
          <button onClick={()=>setDel({ type:'ruta', id:ruta.id, nombre:ruta.nombre })} className="btn-icon-sm bg-red-500 text-white"><Trash2 size={11}/></button>
        </div>
      </div>
      <ArchivosList compact archivos={ruta.archivos || []} onDelete={a=>setDel({ type:'archivo', id:a.id, nombre:a.nombre_archivo })}/>
      <div className="flex items-center flex-wrap gap-2 mt-3">
        {(ruta.etapas || []).sort((a,b)=>(a.orden||0)-(b.orden||0)).map((e,ei)=>(
          <div key={e.id} className="flex items-center gap-1.5">
            <div className={`border-2 rounded-xl p-2.5 min-w-[92px] text-center relative ${clsActive(e.requiere_aprobacion)?'border-cyan-300 bg-cyan-50':'border-gray-200 bg-white'}`}>
              <div className={`w-5 h-5 rounded-full flex items-center justify-center text-white text-[10px] font-black mx-auto mb-1 ${clsActive(e.requiere_aprobacion)?'bg-cyan-500':'bg-gray-400'}`}>{e.orden || ei+1}</div>
              <p className="text-[11px] font-bold text-gray-700 leading-tight">{e.nombre}</p>
              <p className="text-[9px] text-gray-400">{e.responsable}</p>
              <p className="text-[9px] text-primary-700 font-semibold">{e.tipo || 'revision'}{clsActive(e.requiere_firma)?' · firma':''}</p>
              {clsActive(e.requiere_aprobacion) && <CheckCircle2 size={10} className="absolute top-1.5 right-1.5 text-cyan-400"/>}
              <div className="flex justify-center gap-1 mt-1.5">
                <button onClick={()=>setModal({ type:'etapa', rutaId:ruta.id, id:e.id, data:{ ...emptyEtapa, ...e } })} className="w-5 h-5 rounded bg-amber-500 text-white flex items-center justify-center"><Edit2 size={9}/></button>
                <button onClick={()=>setDel({ type:'etapa', rutaId:ruta.id, id:e.id, nombre:e.nombre })} className="w-5 h-5 rounded bg-red-500 text-white flex items-center justify-center"><Trash2 size={9}/></button>
              </div>
            </div>
            {ei<(ruta.etapas||[]).length-1 && <ArrowRight size={13} className="text-gray-300 flex-shrink-0"/>}
          </div>
        ))}
      </div>
    </div>
  )
}

function RequisitosTable({ reqs, setModal, setDel }) {
  return <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th className="tbl-head">Requisito</th><th className="tbl-head">Documento</th><th className="tbl-head">Tipo</th><th className="tbl-head">Obligatorio</th><th className="tbl-head">Estado</th><th className="tbl-head text-right">Acciones</th></tr></thead><tbody className="divide-y divide-gray-100 bg-white">{reqs.sort(byName).map(r=><tr key={r.id}><td className="tbl-cell"><p className="font-semibold text-gray-800">{r.nombre}</p><p className="text-xs text-gray-400">{r.descripcion}</p></td><td className="tbl-cell"><p className="font-semibold text-gray-700">{r.documento_nombre}</p><p className="text-xs text-gray-400">{r.documento_codigo} · {r.categoria_nombre}</p></td><td className="tbl-cell"><span className="badge bg-cyan-100 text-cyan-700">{r.tipo}</span></td><td className="tbl-cell">{yesNo(r.obligatorio)}</td><td className="tbl-cell">{clsActive(r.activo)?'Activo':'Inactivo'}</td><td className="tbl-cell"><div className="flex justify-end gap-1"><button onClick={()=>setModal({ type:'archivo', entity:{ tipo:'requisito', id:r.id, nombre:r.nombre } })} className="btn-icon-sm bg-cyan-500 text-white"><Upload size={11}/></button><button onClick={()=>setModal({ type:'requisito', id:r.id, data:{ ...emptyReq, ...r } })} className="btn-icon-sm bg-amber-500 text-white"><Edit2 size={11}/></button><button onClick={()=>setDel({ type:'requisito', id:r.id, nombre:r.nombre })} className="btn-icon-sm bg-red-500 text-white"><Trash2 size={11}/></button></div></td></tr>)}</tbody></table>{!reqs.length && <p className="text-sm text-gray-400 text-center py-10">No hay requisitos registrados.</p>}</div>
}

function RutasTable({ rutas, setModal, setDel }) {
  return <div className="space-y-3">{rutas.map(r=><div key={r.id} className="border border-gray-100 rounded-xl p-4 bg-white"><div className="flex items-center justify-between gap-3 mb-2"><div><p className="font-bold text-gray-800">{r.nombre}</p><p className="text-xs text-gray-400">{r.documento_codigo} · {r.documento_nombre} · {r.categoria_nombre}</p></div><div className="flex gap-1"><button onClick={()=>setModal({ type:'etapa', rutaId:r.id, data:{ ...emptyEtapa, orden:(r.etapas?.length || 0)+1 } })} className="btn-ghost btn-sm"><Plus size={12}/> Etapa</button><button onClick={()=>setModal({ type:'ruta', id:r.id, data:{ ...emptyRuta, ...r } })} className="btn-icon bg-amber-500 text-white"><Edit2 size={13}/></button><button onClick={()=>setDel({ type:'ruta', id:r.id, nombre:r.nombre })} className="btn-icon bg-red-500 text-white"><Trash2 size={13}/></button></div></div><RutaCard ruta={r} setModal={setModal} setDel={setDel}/></div>)}{!rutas.length && <p className="text-sm text-gray-400 text-center py-10">No hay rutas registradas.</p>}</div>
}

function CatalogModal({ modal, setModal, cats, docs, saving, run }) {
  if (!modal) return null
  const title = {
    categoria: modal.id ? 'Editar categoría' : 'Nueva categoría',
    documento: modal.id ? 'Editar documento' : 'Nuevo documento',
    requisito: modal.id ? 'Editar requisito' : 'Nuevo requisito',
    ruta: modal.id ? 'Editar ruta' : 'Nueva ruta',
    etapa: modal.id ? 'Editar etapa' : 'Nueva etapa',
    archivo: `Subir archivo: ${modal.entity?.nombre || ''}`,
  }[modal.type]

  return <Modal open={!!modal} onClose={()=>setModal(null)} title={title} size={modal.type==='archivo' ? 'md' : 'lg'}>
    {modal.type==='categoria' && <CatForm initial={modal.data} saving={saving} onSubmit={data=>run(()=>modal.id?catalogoApi.editarCategoria(modal.id,data):catalogoApi.crearCategoria(data), modal.id?'Categoría actualizada':'Categoría creada')}/>}    
    {modal.type==='documento' && <DocForm initial={modal.data} cats={cats} saving={saving} onSubmit={data=>run(()=>modal.id?catalogoApi.editarDocumento(modal.id,data):catalogoApi.crearDocumento(data), modal.id?'Documento actualizado':'Documento creado')}/>}    
    {modal.type==='requisito' && <ReqForm initial={modal.data} docs={docs} saving={saving} onSubmit={data=>run(()=>modal.id?catalogoApi.editarRequisito(modal.id,data):catalogoApi.crearRequisito(data), modal.id?'Requisito actualizado':'Requisito creado')}/>}    
    {modal.type==='ruta' && <RutaForm initial={modal.data} docs={docs} saving={saving} onSubmit={data=>run(()=>modal.id?catalogoApi.editarRuta(modal.id,data):catalogoApi.crearRuta(data), modal.id?'Ruta actualizada':'Ruta creada')}/>}    
    {modal.type==='etapa' && <EtapaForm initial={modal.data} saving={saving} onSubmit={data=>run(()=>modal.id?catalogoApi.editarEtapa(modal.rutaId,modal.id,data):catalogoApi.crearEtapa(modal.rutaId,data), modal.id?'Etapa actualizada':'Etapa creada')}/>}    
    {modal.type==='archivo' && <ArchivoForm entity={modal.entity} saving={saving} onSubmit={data=>run(()=>catalogoApi.subirArchivo(data), 'Archivo subido correctamente')}/>}    
  </Modal>
}

function CatForm({ initial, onSubmit, saving }) {
  const [form, setForm] = useState(initial || emptyCat)
  return <FormShell saving={saving} disabled={!form.nombre} onSubmit={()=>onSubmit(form)}><Field label="Nombre" required><input className="field" value={form.nombre || ''} onChange={e=>setForm({...form,nombre:e.target.value})}/></Field><Field label="Descripción"><textarea className="field h-24 resize-none" value={form.descripcion || ''} onChange={e=>setForm({...form,descripcion:e.target.value})}/></Field><div className="grid sm:grid-cols-2 gap-3"><Field label="Orden"><input type="number" className="field" value={form.orden || 0} onChange={e=>setForm({...form,orden:Number(e.target.value)})}/></Field><Field label="Activo"><select className="select" value={clsActive(form.activo)?1:0} onChange={e=>setForm({...form,activo:Number(e.target.value)})}><option value={1}>Activo</option><option value={0}>Inactivo</option></select></Field></div></FormShell>
}

function DocForm({ initial, cats, onSubmit, saving }) {
  const [form, setForm] = useState(initial || emptyDoc)
  return <FormShell saving={saving} disabled={!form.nombre || !form.categoria_id} onSubmit={()=>onSubmit(form)}><div className="grid sm:grid-cols-2 gap-3"><Field label="Categoría" required><select className="select" value={form.categoria_id || ''} onChange={e=>setForm({...form,categoria_id:e.target.value})}>{cats.map(c=><option key={c.id} value={c.id}>{c.nombre}</option>)}</select></Field><Field label="Código"><input className="field" value={form.codigo || ''} onChange={e=>setForm({...form,codigo:e.target.value})} placeholder="Auto si se deja vacío"/></Field></div><Field label="Nombre" required><input className="field" value={form.nombre || ''} onChange={e=>setForm({...form,nombre:e.target.value})}/></Field><Field label="Descripción"><textarea className="field h-20 resize-none" value={form.descripcion || ''} onChange={e=>setForm({...form,descripcion:e.target.value})}/></Field><div className="grid sm:grid-cols-4 gap-3"><Field label="Costo S/"><input type="number" step="0.01" className="field" value={form.costo || 0} onChange={e=>setForm({...form,costo:Number(e.target.value)})}/></Field><Field label="Días hábiles"><input type="number" className="field" value={form.dias_habiles || 5} onChange={e=>setForm({...form,dias_habiles:Number(e.target.value)})}/></Field><Field label="Responsable"><input className="field" value={form.responsable || ''} onChange={e=>setForm({...form,responsable:e.target.value})}/></Field><Field label="Activo"><select className="select" value={clsActive(form.activo)?1:0} onChange={e=>setForm({...form,activo:Number(e.target.value)})}><option value={1}>Activo</option><option value={0}>Inactivo</option></select></Field></div></FormShell>
}

function ReqForm({ initial, docs, onSubmit, saving }) {
  const [form, setForm] = useState(initial || emptyReq)
  return <FormShell saving={saving} disabled={!form.nombre || !form.documento_servicio_id} onSubmit={()=>onSubmit(form)}><Field label="Documento" required><select className="select" value={form.documento_servicio_id || ''} onChange={e=>setForm({...form,documento_servicio_id:e.target.value})}>{docs.map(d=><option key={d.id} value={d.id}>{d.codigo} · {d.nombre}</option>)}</select></Field><Field label="Nombre" required><input className="field" value={form.nombre || ''} onChange={e=>setForm({...form,nombre:e.target.value})}/></Field><Field label="Descripción"><textarea className="field h-20 resize-none" value={form.descripcion || ''} onChange={e=>setForm({...form,descripcion:e.target.value})}/></Field><div className="grid sm:grid-cols-4 gap-3"><Field label="Tipo"><select className="select" value={form.tipo || 'manual'} onChange={e=>setForm({...form,tipo:e.target.value})}><option value="manual">Manual / con archivo</option><option value="automatico">Automático</option></select></Field><Field label="Obligatorio"><select className="select" value={clsActive(form.obligatorio)?1:0} onChange={e=>setForm({...form,obligatorio:Number(e.target.value)})}><option value={1}>Sí</option><option value={0}>No</option></select></Field><Field label="Activo"><select className="select" value={clsActive(form.activo)?1:0} onChange={e=>setForm({...form,activo:Number(e.target.value)})}><option value={1}>Activo</option><option value={0}>Inactivo</option></select></Field><Field label="Orden"><input type="number" className="field" value={form.orden || 1} onChange={e=>setForm({...form,orden:Number(e.target.value)})}/></Field></div></FormShell>
}

function RutaForm({ initial, docs, onSubmit, saving }) {
  const [form, setForm] = useState(initial || emptyRuta)
  return <FormShell saving={saving} disabled={!form.nombre || !form.documento_servicio_id} onSubmit={()=>onSubmit(form)}><Field label="Documento" required><select className="select" value={form.documento_servicio_id || ''} onChange={e=>setForm({...form,documento_servicio_id:e.target.value})}>{docs.map(d=><option key={d.id} value={d.id}>{d.codigo} · {d.nombre}</option>)}</select></Field><Field label="Nombre" required><input className="field" value={form.nombre || ''} onChange={e=>setForm({...form,nombre:e.target.value})}/></Field><Field label="Descripción"><textarea className="field h-20 resize-none" value={form.descripcion || ''} onChange={e=>setForm({...form,descripcion:e.target.value})}/></Field><div className="grid sm:grid-cols-2 gap-3"><Field label="Tiempo de respuesta (días)"><input type="number" className="field" value={form.tiempo_respuesta_dias || 5} onChange={e=>setForm({...form,tiempo_respuesta_dias:Number(e.target.value)})}/></Field><Field label="Activo"><select className="select" value={clsActive(form.activo)?1:0} onChange={e=>setForm({...form,activo:Number(e.target.value)})}><option value={1}>Activo</option><option value={0}>Inactivo</option></select></Field></div></FormShell>
}

function EtapaForm({ initial, onSubmit, saving }) {
  const [form, setForm] = useState(initial || emptyEtapa)
  return <FormShell saving={saving} disabled={!form.nombre} onSubmit={()=>onSubmit(form)}><div className="grid sm:grid-cols-2 gap-3"><Field label="Orden"><input type="number" className="field" value={form.orden || 1} onChange={e=>setForm({...form,orden:Number(e.target.value)})}/></Field><Field label="Tipo"><select className="select" value={form.tipo || 'revision'} onChange={e=>setForm({...form,tipo:e.target.value})}><option value="recepcion">Recepción</option><option value="validacion">Validación requisitos</option><option value="vb">VB</option><option value="consejo">Consejo</option><option value="firma">Firma</option><option value="emision">Emisión</option><option value="entrega">Entrega</option><option value="revision">Revisión</option></select></Field></div><Field label="Nombre" required><input className="field" value={form.nombre || ''} onChange={e=>setForm({...form,nombre:e.target.value})}/></Field><Field label="Responsable"><input className="field" value={form.responsable || ''} onChange={e=>setForm({...form,responsable:e.target.value})}/></Field><div className="grid sm:grid-cols-2 gap-3"><Field label="Requiere aprobación"><select className="select" value={clsActive(form.requiere_aprobacion)?1:0} onChange={e=>setForm({...form,requiere_aprobacion:Number(e.target.value)})}><option value={1}>Sí</option><option value={0}>No</option></select></Field><Field label="Requiere firma/VB"><select className="select" value={clsActive(form.requiere_firma)?1:0} onChange={e=>setForm({...form,requiere_firma:Number(e.target.value)})}><option value={1}>Sí</option><option value={0}>No</option></select></Field></div></FormShell>
}

function ArchivoForm({ entity, onSubmit, saving }) {
  const [file, setFile] = useState(null)
  const [descripcion, setDescripcion] = useState('')
  const [loadingFile, setLoadingFile] = useState(false)
  const submit = async () => {
    if (!file) return
    setLoadingFile(true)
    try {
      const data = await fileToBase64(file)
      await onSubmit({ entidad_tipo:entity.tipo, entidad_id:entity.id, nombre_archivo:file.name, tipo_archivo:file.type || 'application/octet-stream', tamano:file.size, descripcion, data_base64:data })
    } finally { setLoadingFile(false) }
  }
  return <div className="space-y-4"><Alert type="info" title="Almacenamiento persistente" message="El archivo se guardará en MinIO. Si MinIO no estuviera disponible, el backend usará respaldo local persistente en /data/uploads."/><Field label="Entidad"><input className="field" value={`${entity.tipo} · ${entity.nombre}`} disabled/></Field><Field label="Descripción"><textarea className="field h-20 resize-none" value={descripcion} onChange={e=>setDescripcion(e.target.value)} placeholder="Ej.: Modelo oficial, instructivo, formato editable..."/></Field><Field label="Archivo" required hint="PDF, imagen o documento. Máximo 20 MB."><input className="field" type="file" onChange={e=>setFile(e.target.files?.[0] || null)}/></Field><button onClick={submit} disabled={saving || loadingFile || !file} className="w-full btn-primary justify-center"><Upload size={15}/>{saving || loadingFile ? 'Subiendo…' : 'Subir archivo'}</button></div>
}

function FormShell({ children, onSubmit, disabled, saving }) {
  return <div className="space-y-4">{children}<div className="flex gap-2 pt-2"><button onClick={onSubmit} disabled={saving || disabled} className="btn-primary flex-1"><Save size={15}/>{saving?'Guardando…':'Guardar'}</button><button type="button" onClick={()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))} className="btn-ghost hidden"><XCircle size={15}/>Cancelar</button></div></div>
}
