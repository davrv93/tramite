import { useEffect, useState } from 'react'
import { Plus, Edit2, Trash2, RefreshCw, CheckCircle2, ShieldCheck, Bot, Save } from 'lucide-react'
import { firmasApi, sistemaApi, academicSyncApi } from '../services/api'
import { Modal, ConfirmModal, Spinner, Field } from '../components/UI'

const EMPTY = { nombre:'', cargo:'', unidad:'', tipo:'firma', modo:'manual', orden:1, activo:1, sello_texto:'', demo_firma:1, plantilla_demo:'[{{firma_tipo}} DEMO - SIN VALIDEZ LEGAL] {{firma_nombre}}\n{{firma_cargo}} - {{firma_unidad}}\nSello: {{firma_sello}}\nCódigo demo: {{firma_codigo}}\nFecha: {{fecha_firma}}' }

function imageToJpegBase64(file) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve(null)
    const img = new Image()
    img.onload = () => {
      const max = 900
      const ratio = Math.min(1, max / Math.max(img.width, img.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(img.width * ratio))
      canvas.height = Math.max(1, Math.round(img.height * ratio))
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      resolve(canvas.toDataURL('image/jpeg', 0.86))
    }
    img.onerror = reject
    img.src = URL.createObjectURL(file)
  })
}

export default function ConfiguracionPage() {
  const [firmas, setFirmas] = useState([])
  const [config, setConfig] = useState([])
  const [loading, setLoading] = useState(true)
  const [modal, setModal] = useState(false)
  const [edit, setEdit] = useState(null)
  const [del, setDel] = useState(null)
  const [savingChat, setSavingChat] = useState(false)
  const [syncCfg, setSyncCfg] = useState(null)
  const [syncRuns, setSyncRuns] = useState([])
  const [syncJobs, setSyncJobs] = useState([])
  const [savingSync, setSavingSync] = useState(false)

  const fetch = async () => {
    setLoading(true)
    try {
      const [f, c, sc, sr, sj] = await Promise.all([firmasApi.list(), sistemaApi.config(), academicSyncApi.config().catch(()=>({data:{config:null}})), academicSyncApi.runs().catch(()=>({data:[]})), academicSyncApi.jobs().catch(()=>({data:[]}))])
      setFirmas(f.data || [])
      setConfig(c.data?.config || [])
      setSyncCfg(sc.data?.config || null)
      setSyncRuns(sr.data || [])
      setSyncJobs(sj.data || [])
    } finally { setLoading(false) }
  }
  useEffect(() => { fetch() }, [])

  const cfgValue = (key, fallback = '') => config.find(c => c.clave === key)?.valor ?? fallback
  const chatbotEnabled = String(cfgValue('chatbot_enabled', '1')) === '1'
  const chatbotWelcome = cfgValue('chatbot_welcome', 'Hola, soy el asistente LAMB. Puedo ayudarte con trámites, requisitos, pagos, adjuntos, estados, firmas, VB y aprobaciones de consejo.')

  const saveChatbot = async (enabled, welcome = chatbotWelcome) => {
    setSavingChat(true)
    try {
      await sistemaApi.updateConfig('chatbot_enabled', enabled ? '1' : '0')
      await sistemaApi.updateConfig('chatbot_welcome', welcome)
      window.dispatchEvent(new Event('lamb-chatbot-config-changed'))
      await fetch()
    } finally {
      setSavingChat(false)
    }
  }

  return (
    <div className="page animate-fade">
      <div className="card flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-navy-900 rounded-xl flex items-center justify-center text-white"><ShieldCheck size={18}/></div>
          <div>
            <h2 className="font-bold text-gray-800">Configuración del flujo</h2>
            <p className="text-xs text-gray-400">VB, firmas digitales, aprobación de consejo y parámetros operativos</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={fetch} className="btn-ghost btn-sm"><RefreshCw size={13}/></button>
          <button onClick={()=>{setEdit(null);setModal(true)}} className="btn-primary btn-sm"><Plus size={13}/> Nuevo firmante</button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 card p-0 overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100">
            <h3 className="text-sm font-black text-gray-800">Firmas, VB y órganos colegiados</h3>
            <p className="text-xs text-gray-400 mt-1">Estos registros se usan al aplicar VB automático, firma manual o aprobación de consejo.</p>
          </div>
          {loading ? <div className="flex justify-center py-14"><Spinner size={32}/></div> : (
            <table className="w-full">
              <thead><tr>{['Orden','Nombre','Cargo / Unidad','Tipo','Modo','Visual','Estado',''].map(h=><th key={h} className="tbl-head first:rounded-none last:rounded-none">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-gray-50">
                {firmas.map(f => (
                  <tr key={f.id} className="hover:bg-navy-50/30">
                    <td className="tbl-cell text-xs font-bold text-gray-400">{f.orden}</td>
                    <td className="tbl-cell"><p className="text-xs font-bold text-gray-800">{f.nombre}</p><p className="text-[10px] text-gray-400">{f.sello_texto || 'Sin sello personalizado'} {Number(f.demo_firma ?? 1)===1 ? '· demo habilitado' : '· demo deshabilitado'}</p></td>
                    <td className="tbl-cell"><p className="text-xs text-gray-700">{f.cargo}</p><p className="text-[10px] text-gray-400">{f.unidad || '—'}</p></td>
                    <td className="tbl-cell"><span className="badge bg-cyan-100 text-cyan-700 capitalize">{f.tipo}</span></td>
                    <td className="tbl-cell"><span className="badge bg-amber-100 text-amber-700 capitalize">{f.modo}</span></td>
                    <td className="tbl-cell"><div className="flex gap-2 items-center">{f.firma_imagen_object_key && <img src={firmasApi.imageUrl(f.id,'firma')} className="h-9 w-20 object-contain border rounded bg-white"/>}{f.sello_imagen_object_key && <img src={firmasApi.imageUrl(f.id,'sello')} className="h-9 w-14 object-contain border rounded bg-white"/>}{!f.firma_imagen_object_key && !f.sello_imagen_object_key && <span className="text-[10px] text-gray-400">Sin imagen</span>}</div></td>
                    <td className="tbl-cell"><span className={`badge ${f.activo ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>{f.activo ? 'Activo' : 'Inactivo'}</span></td>
                    <td className="tbl-cell"><div className="flex gap-1"><button onClick={()=>{setEdit(f);setModal(true)}} className="btn-icon-sm bg-amber-500 text-white"><Edit2 size={12}/></button><button onClick={()=>setDel(f)} className="btn-icon-sm bg-red-500 text-white"><Trash2 size={12}/></button></div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="space-y-4">
          <div className="card">
            <h3 className="text-sm font-black text-gray-800 mb-3">Motor de aprobación</h3>
            <div className="space-y-2">
              {['Validación de requisitos manuales y automáticos','VB Secretaría General configurable','Aprobación de Consejo de Facultad','Aprobación de Consejo Universitario','Firma digital manual o automática con código de verificación'].map(x => (
                <p key={x} className="text-xs text-gray-600 flex gap-2"><CheckCircle2 size={14} className="text-emerald-500 flex-shrink-0"/> {x}</p>
              ))}
            </div>
          </div>
          <div className="card">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <h3 className="text-sm font-black text-gray-800 flex items-center gap-2"><Bot size={16} className="text-cyan-600"/> Chatbot de consultas</h3>
                <p className="text-xs text-gray-400 mt-1">Responde usando contexto real de solicitudes, requisitos, pagos, adjuntos, firmas, VB y consejo.</p>
              </div>
              <button
                disabled={savingChat}
                onClick={() => saveChatbot(!chatbotEnabled)}
                className={`relative inline-flex h-7 w-12 items-center rounded-full transition ${chatbotEnabled ? 'bg-emerald-500' : 'bg-gray-300'} disabled:opacity-60`}
                title={chatbotEnabled ? 'Desactivar chatbot' : 'Activar chatbot'}
              >
                <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${chatbotEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
              </button>
            </div>
            <div className="rounded-xl border border-gray-100 bg-gray-50 p-3">
              <p className="text-[10px] uppercase font-black text-gray-400 mb-1">Estado</p>
              <span className={`badge ${chatbotEnabled ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>{chatbotEnabled ? 'Habilitado' : 'Deshabilitado'}</span>
              <p className="text-[11px] text-gray-500 mt-2">Cuando está deshabilitado, el widget desaparece para alumnos y usuarios administrativos.</p>
            </div>
            <ChatWelcomeEditor value={chatbotWelcome} disabled={savingChat} onSave={(v)=>saveChatbot(chatbotEnabled, v)} />
          </div>

          <AcademicSyncCard cfg={syncCfg} runs={syncRuns} jobs={syncJobs} disabled={savingSync} onSave={async (payload)=>{setSavingSync(true); try { await academicSyncApi.updateConfig(payload); await fetch() } finally { setSavingSync(false) }}} onTest={async (codigo)=>{setSavingSync(true); try { const r = await academicSyncApi.test({ codigo }); alert(r.data?.message || 'Prueba ejecutada') } catch(e) { alert(e?.response?.data?.message || 'No se pudo probar la API académica') } finally { setSavingSync(false) }}} onDispatch={async (id)=>{setSavingSync(true); try { await academicSyncApi.dispatchJob(id); await fetch() } finally { setSavingSync(false) }}} />

          <div className="card">
            <h3 className="text-sm font-black text-gray-800 mb-3">Parámetros activos</h3>
            <div className="space-y-2">
              {config.map(c => <div key={c.clave} className="p-3 bg-gray-50 rounded-xl"><p className="text-[10px] text-gray-400 uppercase font-bold">{c.clave}</p><p className="text-xs font-semibold text-gray-700 break-words">{c.valor}</p><p className="text-[10px] text-gray-400 mt-1">{c.descripcion}</p></div>)}
            </div>
          </div>
        </div>
      </div>

      <Modal open={modal} onClose={()=>setModal(false)} title={edit ? 'Editar firmante / VB' : 'Nuevo firmante / VB'}>
        <FirmaForm item={edit} onSuccess={()=>{setModal(false);fetch()}} />
      </Modal>
      <ConfirmModal open={!!del} onClose={()=>setDel(null)} onConfirm={async()=>{await firmasApi.remove(del.id);setDel(null);fetch()}} title="Desactivar firmante" message={`¿Desactivar "${del?.nombre}"?`} />
    </div>
  )
}



function AcademicSyncCard({ cfg, runs=[], jobs=[], disabled, onSave, onTest, onDispatch }) {
  const [draft, setDraft] = useState(cfg || {})
  const [codigo, setCodigo] = useState('')
  useEffect(() => { setDraft(cfg || {}) }, [cfg])
  const set = (k,v) => setDraft(p => ({ ...p, [k]: v }))
  if (!cfg) return null
  return (
    <div className="card">
      <h3 className="text-sm font-black text-gray-800 mb-1">Sincronización académica</h3>
      <p className="text-xs text-gray-400 mb-3">Al iniciar sesión sincroniza cursos del alumno desde API externa o desde tablas espejo locales. Al cerrar retiro actualiza espejo local y deja/pusha job de servicio.</p>
      <div className="space-y-2">
        <label className="flex items-center justify-between text-xs font-bold text-gray-600 bg-gray-50 p-2 rounded-xl"><span>Sync habilitado</span><input type="checkbox" checked={!!draft.enabled} onChange={e=>set('enabled', e.target.checked)} /></label>
        <label className="flex items-center justify-between text-xs font-bold text-gray-600 bg-gray-50 p-2 rounded-xl"><span>Sincronizar al login</span><input type="checkbox" checked={!!draft.sync_on_login} onChange={e=>set('sync_on_login', e.target.checked)} /></label>
        <label className="flex items-center justify-between text-xs font-bold text-gray-600 bg-gray-50 p-2 rounded-xl"><span>Fallback local si API falla</span><input type="checkbox" checked={!!draft.fallback_local} onChange={e=>set('fallback_local', e.target.checked)} /></label>
        <label className="flex items-center justify-between text-xs font-bold text-gray-600 bg-gray-50 p-2 rounded-xl"><span>Push retiro al servicio</span><input type="checkbox" checked={!!draft.push_on_withdrawal} onChange={e=>set('push_on_withdrawal', e.target.checked)} /></label>
        <Field label="Origen"><select className="field" value={draft.source || 'api'} onChange={e=>set('source', e.target.value)}><option value="local">Tablas espejo locales</option><option value="api">API sistema académico</option><option value="disabled">Deshabilitado</option></select></Field>
        <Field label="Contrato API"><select className="field" value={draft.contract || 'lamb_tramites'} onChange={e=>set('contract', e.target.value)}><option value="lamb_tramites">LAMB Trámites académico</option><option value="generic">Genérico</option></select></Field>
        <Field label="Modo Authorization"><select className="field" value={draft.auth_scheme || 'raw'} onChange={e=>set('auth_scheme', e.target.value)}><option value="raw">Token directo</option><option value="bearer">Bearer token</option></select></Field>
        <Field label="URL base API"><input className="field" value={draft.base_url || ''} onChange={e=>set('base_url', e.target.value)} placeholder="https://www.upeu.dev/lamb-academic/backs/resources" /></Field>
        <Field label="Token API académica"><input className="field" value={draft.token || ''} onChange={e=>set('token', e.target.value)} placeholder={draft.has_token ? 'Token configurado; escribe uno nuevo para reemplazar' : 'Authorization token'} /></Field>
        <Field label="Endpoint alumno"><input className="field" value={draft.student_endpoint || ''} onChange={e=>set('student_endpoint', e.target.value)} /></Field>
        <Field label="Endpoint cursos"><input className="field" value={draft.courses_endpoint || ''} onChange={e=>set('courses_endpoint', e.target.value)} /></Field>
        <Field label="Endpoint retiro/sync"><input className="field" value={draft.withdrawal_endpoint || ''} onChange={e=>set('withdrawal_endpoint', e.target.value)} /></Field>
        <button disabled={disabled} onClick={()=>onSave({
          academic_sync_enabled: draft.enabled ? '1' : '0',
          academic_sync_source: draft.source || 'local',
          academic_sync_on_login: draft.sync_on_login ? '1' : '0',
          academic_sync_fallback_local: draft.fallback_local ? '1' : '0',
          academic_sync_push_on_withdrawal: draft.push_on_withdrawal ? '1' : '0',
          academic_api_contract: draft.contract || 'lamb_tramites',
          academic_api_auth_scheme: draft.auth_scheme || 'raw',
          academic_api_base_url: draft.base_url || '',
          ...(draft.token && !String(draft.token).includes('••••') ? { academic_api_token: draft.token } : {}),
          academic_api_student_endpoint: draft.student_endpoint || '/api/lamb-tramites/student-academic-info',
          academic_api_courses_endpoint: draft.courses_endpoint || '/api/lamb-tramites/student-academic-info',
          academic_api_withdrawal_endpoint: draft.withdrawal_endpoint || '/api/lamb-tramites/withdraw-courses',
        })} className="btn-primary btn-sm w-full justify-center"><Save size={13}/> Guardar sync académico</button>
        <div className="flex gap-2"><input className="field text-xs" value={codigo} onChange={e=>setCodigo(e.target.value)} placeholder="Código alumno para probar"/><button disabled={disabled} onClick={()=>onTest(codigo)} className="btn-ghost btn-sm">Probar</button></div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 text-xs"><div className="p-3 rounded-xl bg-cyan-50"><p className="font-black text-cyan-700">Runs</p><p className="text-lg font-black text-cyan-900">{runs.length}</p></div><div className="p-3 rounded-xl bg-amber-50"><p className="font-black text-amber-700">Jobs</p><p className="text-lg font-black text-amber-900">{jobs.length}</p></div></div>
      <div className="mt-3 max-h-44 overflow-auto space-y-2">
        {jobs.slice(0,5).map(j => <div key={j.id} className="p-2 rounded-xl border border-gray-100 text-[10px]"><div className="flex justify-between gap-2"><b>{j.entidad}</b><span className="badge bg-gray-100 text-gray-600">{j.estado}</span></div><p className="text-gray-400 truncate">Solicitud #{j.solicitud_id} · {j.accion}</p>{['pendiente','pendiente_servicio','error'].includes(j.estado)&&<button onClick={()=>onDispatch(j.id)} className="mt-1 text-cyan-700 font-bold">Despachar</button>}</div>)}
      </div>
    </div>
  )
}

function ChatWelcomeEditor({ value, onSave, disabled }) {
  const [draft, setDraft] = useState(value || '')
  useEffect(() => { setDraft(value || '') }, [value])
  return (
    <div className="mt-3 rounded-xl border border-gray-100 bg-white p-3">
      <label className="mb-1 block text-[10px] font-black uppercase text-gray-400">Mensaje inicial</label>
      <textarea className="field min-h-[88px] text-xs" value={draft} onChange={e=>setDraft(e.target.value)} />
      <button disabled={disabled} onClick={()=>onSave(draft)} className="mt-2 btn-primary btn-sm w-full justify-center">
        <Save size={13}/> Guardar mensaje
      </button>
    </div>
  )
}

function FirmaForm({ item, onSuccess }) {
  const [f,setF] = useState(item || EMPTY)
  const [firmaFile,setFirmaFile] = useState(null)
  const [selloFile,setSelloFile] = useState(null)
  const [busy,setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    try {
      const payload = { ...f }
      if (firmaFile) { payload.firma_data_base64 = await imageToJpegBase64(firmaFile); payload.firma_nombre = firmaFile.name.replace(/\.[^.]+$/, '.jpg'); payload.firma_tipo = 'image/jpeg' }
      if (selloFile) { payload.sello_data_base64 = await imageToJpegBase64(selloFile); payload.sello_nombre = selloFile.name.replace(/\.[^.]+$/, '.jpg'); payload.sello_tipo = 'image/jpeg' }
      if (item) await firmasApi.update(item.id, payload)
      else await firmasApi.create(payload)
      onSuccess()
    } finally { setBusy(false) }
  }
  return (
    <div className="space-y-4">
      <Field label="Nombre institucional" required><input className="field" value={f.nombre||''} onChange={e=>setF({...f,nombre:e.target.value})}/></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Cargo" required><input className="field" value={f.cargo||''} onChange={e=>setF({...f,cargo:e.target.value})}/></Field>
        <Field label="Unidad"><input className="field" value={f.unidad||''} onChange={e=>setF({...f,unidad:e.target.value})}/></Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Tipo"><select className="select" value={f.tipo||'firma'} onChange={e=>setF({...f,tipo:e.target.value})}>{['firma','vb','consejo'].map(x=><option key={x} value={x}>{x}</option>)}</select></Field>
        <Field label="Modo"><select className="select" value={f.modo||'manual'} onChange={e=>setF({...f,modo:e.target.value})}>{['manual','automatico'].map(x=><option key={x} value={x}>{x}</option>)}</select></Field>
        <Field label="Orden"><input type="number" className="field" value={f.orden||1} onChange={e=>setF({...f,orden:Number(e.target.value)})}/></Field>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <Field label="Imagen de firma demo" hint="Se convierte a JPG y se almacena en MinIO. Siempre se rotula como DEMO / SIN VALIDEZ LEGAL."><input type="file" accept="image/*" className="field" onChange={e=>setFirmaFile(e.target.files?.[0] || null)}/>{item?.firma_imagen_object_key && <img src={firmasApi.imageUrl(item.id,'firma')} className="mt-2 h-16 object-contain border rounded-xl bg-white p-1"/>}</Field>
        <Field label="Imagen de sello demo" hint="Asocia un sello visual demostrativo al firmante o área."><input type="file" accept="image/*" className="field" onChange={e=>setSelloFile(e.target.files?.[0] || null)}/>{item?.sello_imagen_object_key && <img src={firmasApi.imageUrl(item.id,'sello')} className="mt-2 h-16 object-contain border rounded-xl bg-white p-1"/>}</Field>
      </div>
      <Field label="Sello / texto legal"><textarea className="field min-h-[80px]" value={f.sello_texto||''} onChange={e=>setF({...f,sello_texto:e.target.value})}/></Field>
      <Field label="Plantilla demo si aún no existe firma real" hint="No se registra como firma real; solo renderiza una muestra marcada como DEMO usando variables."><textarea className="field min-h-[110px] font-mono text-xs" value={f.plantilla_demo||''} onChange={e=>setF({...f,plantilla_demo:e.target.value})}/></Field>
      <Field label="Uso demostrativo"><select className="select" value={f.demo_firma ?? 1} onChange={e=>setF({...f,demo_firma:Number(e.target.value)})}><option value="1">Usar esta plantilla si falta firma real</option><option value="0">No usar como demo</option></select></Field>
      <div className="rounded-xl bg-amber-50 border border-amber-100 p-3 text-[11px] text-amber-800">Las imágenes cargadas se muestran en el PDF final solo como demostración. El sistema las marca siempre como <b>DEMO / SIN VALIDEZ LEGAL</b>.</div>
      <button disabled={busy} onClick={submit} className="w-full btn-primary justify-center">{busy?'Guardando…':'Guardar configuración'}</button>
    </div>
  )
}
