import { useState } from 'react'
import { Save, UserRound, KeyRound } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { authApi } from '../services/api'
import { Field, Alert } from '../components/UI'

export default function PerfilPage() {
  const { user } = useAuth()
  const [form, setForm] = useState({ nombre:user?.nombre || '', apellidos:user?.apellidos || '', dni:user?.dni || '', telefono:user?.telefono || '', password:'' })
  const [notice, setNotice] = useState(null)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true); setNotice(null)
    try { await authApi.profile(form); setNotice({ type:'success', title:'Perfil actualizado', message:'Los cambios se aplicarán completamente al volver a cargar la sesión.' }) }
    catch(e) { setNotice({ type:'error', title:'No se pudo guardar', message:e?.response?.data?.message || e.message }) }
    finally { setBusy(false) }
  }
  return <div className="page animate-fade"><div className="card flex items-center gap-3"><div className="w-10 h-10 rounded-xl bg-navy-900 text-white flex items-center justify-center"><UserRound size={18}/></div><div><h2 className="font-bold text-gray-800">Mi perfil</h2><p className="text-xs text-gray-400">Datos personales y contraseña del usuario conectado</p></div></div>{notice && <Alert type={notice.type} title={notice.title} message={notice.message}/>}<div className="card max-w-3xl space-y-4"><div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><Field label="Nombre"><input className="field" value={form.nombre} onChange={e=>setForm({...form,nombre:e.target.value})}/></Field><Field label="Apellidos"><input className="field" value={form.apellidos} onChange={e=>setForm({...form,apellidos:e.target.value})}/></Field><Field label="DNI"><input className="field" value={form.dni||''} onChange={e=>setForm({...form,dni:e.target.value})}/></Field><Field label="Teléfono"><input className="field" value={form.telefono||''} onChange={e=>setForm({...form,telefono:e.target.value})}/></Field></div><div className="rounded-2xl bg-cyan-50 border border-cyan-100 p-4"><p className="font-bold text-sm text-cyan-800 flex items-center gap-2"><KeyRound size={15}/> Cambiar contraseña</p><p className="text-xs text-cyan-700 mt-1">Deja este campo vacío si no deseas cambiarla.</p><input type="password" className="field mt-3" placeholder="Nueva contraseña" value={form.password} onChange={e=>setForm({...form,password:e.target.value})}/></div><button disabled={busy} onClick={save} className="btn-primary justify-center"><Save size={15}/>{busy?'Guardando…':'Guardar cambios'}</button></div></div>
}
