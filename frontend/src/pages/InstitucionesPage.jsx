import { useEffect, useState } from 'react'
import { Plus, Edit2, Trash2, Building2 } from 'lucide-react'
import { institucionesApi, usuariosApi } from '../services/api'
import { Modal, ConfirmModal, Spinner, EmptyState, Field } from '../components/UI'

/* ── Instituciones ─────────────────────────────────── */
export function InstitucionesPage() {
  const [items, setItems] = useState([])
  const [loading, setL]   = useState(true)
  const [modal, setModal] = useState(false)
  const [del, setDel]     = useState(null)
  const [edit, setEdit]   = useState(null)

  const fetch = () => {
    setL(true)
    institucionesApi.list().then(r=>setItems(r.data||[])).finally(()=>setL(false))
  }
  useEffect(()=>{fetch()},[])

  return (
    <div className="page animate-fade">
      <div className="card flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-navy-900 rounded-xl flex items-center justify-center text-white"><Building2 size={18}/></div>
          <div><h2 className="font-bold text-gray-800">Instituciones Externas</h2>
            <p className="text-xs text-gray-400">Convenios y alianzas institucionales</p></div>
        </div>
        <button onClick={()=>{setEdit(null);setModal(true)}} className="btn-primary btn-sm">
          <Plus size={13}/> Nueva institución
        </button>
      </div>

      {loading
        ? <div className="flex justify-center py-16"><Spinner size={36}/></div>
        : (
          <div className="card p-0 overflow-hidden">
            <table className="w-full">
              <thead>
                <tr>{['Institución','Tipo','País','Ciudad','Contacto','Estado',''].map(h=>(
                  <th key={h} className="tbl-head first:rounded-none last:rounded-none">{h}</th>
                ))}</tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {items.length===0
                  ? <tr><td colSpan={7} className="tbl-cell py-10 text-center text-gray-400">No hay instituciones</td></tr>
                  : items.map(i=>(
                    <tr key={i.id} className="hover:bg-navy-50/30 transition-colors">
                      <td className="tbl-cell">
                        <p className="font-semibold text-gray-800 text-xs">{i.nombre}</p>
                        {i.email && <p className="text-[10px] text-gray-400">{i.email}</p>}
                      </td>
                      <td className="tbl-cell text-xs text-gray-600">{i.tipo||'—'}</td>
                      <td className="tbl-cell text-xs text-gray-600">{i.pais}</td>
                      <td className="tbl-cell text-xs text-gray-600">{i.ciudad||'—'}</td>
                      <td className="tbl-cell text-xs text-gray-600">{i.contacto||'—'}</td>
                      <td className="tbl-cell">
                        <span className={`badge ${i.activo?'bg-emerald-100 text-emerald-700':'bg-gray-100 text-gray-500'}`}>
                          {i.activo?'Activo':'Inactivo'}
                        </span>
                      </td>
                      <td className="tbl-cell">
                        <div className="flex gap-1">
                          <button onClick={()=>{setEdit(i);setModal(true)}}
                            className="btn-icon-sm bg-amber-500 text-white hover:bg-amber-600"><Edit2 size={12}/></button>
                          <button onClick={()=>setDel(i)}
                            className="btn-icon-sm bg-red-500 text-white hover:bg-red-600"><Trash2 size={12}/></button>
                        </div>
                      </td>
                    </tr>
                  ))
                }
              </tbody>
            </table>
          </div>
        )
      }

      <Modal open={modal} onClose={()=>setModal(false)} title={edit?'Editar institución':'Nueva institución'}>
        <InstForm item={edit} onSuccess={()=>{setModal(false);fetch()}}/>
      </Modal>
      <ConfirmModal open={!!del} onClose={()=>setDel(null)}
        onConfirm={async()=>{await institucionesApi.remove(del.id);setDel(null);fetch()}}
        title="Eliminar institución" message={`¿Eliminar "${del?.nombre}"?`}/>
    </div>
  )
}

function InstForm({ item, onSuccess }) {
  const [f, setF] = useState(item||{nombre:'',tipo:'',pais:'Perú',ciudad:'',contacto:'',email:''})
  const submit = async () => {
    try {
      if (item) await institucionesApi.update(item.id,f)
      else await institucionesApi.create(f)
      onSuccess()
    } catch {}
  }
  return (
    <div className="space-y-4">
      <Field label="Nombre" required>
        <input className="field" value={f.nombre||''} onChange={e=>setF({...f,nombre:e.target.value})}/>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        {[['Tipo','tipo'],['País','pais'],['Ciudad','ciudad'],['Contacto','contacto']].map(([l,k])=>(
          <Field key={k} label={l}>
            <input className="field text-sm" value={f[k]||''} onChange={e=>setF({...f,[k]:e.target.value})}/>
          </Field>
        ))}
      </div>
      <Field label="Email">
        <input type="email" className="field" value={f.email||''} onChange={e=>setF({...f,email:e.target.value})}/>
      </Field>
      <button onClick={submit} className="w-full btn-primary justify-center">
        {item?'Guardar cambios':'Crear institución'}
      </button>
    </div>
  )
}

/* ── Usuarios ──────────────────────────────────────── */
export function UsuariosPage() {
  const [items, setItems] = useState([])
  const [loading, setL]   = useState(true)
  const [modal, setModal] = useState(false)
  const [del, setDel]     = useState(null)
  const ROL_STYLE = {
    admin     : 'bg-red-100 text-red-700',
    secretaria: 'bg-blue-100 text-blue-700',
    estudiante: 'bg-emerald-100 text-emerald-700',
    docente   : 'bg-purple-100 text-purple-700',
  }
  const fetch = () => {
    setL(true)
    usuariosApi.list().then(r=>setItems(r.data||[])).finally(()=>setL(false))
  }
  useEffect(()=>{fetch()},[])

  return (
    <div className="page animate-fade">
      <div className="card flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-navy-900 rounded-xl flex items-center justify-center text-white">👥</div>
          <div><h2 className="font-bold text-gray-800">Gestión de Usuarios</h2>
            <p className="text-xs text-gray-400">Administradores, secretaria y estudiantes</p></div>
        </div>
        <button onClick={()=>setModal(true)} className="btn-primary btn-sm">
          <Plus size={13}/> Nuevo usuario
        </button>
      </div>

      {loading
        ? <div className="flex justify-center py-16"><Spinner size={36}/></div>
        : (
          <div className="card p-0 overflow-hidden">
            <table className="w-full">
              <thead>
                <tr>{['#','Usuario','Email','Rol','Cargo / Unidad','Estado',''].map(h=>(
                  <th key={h} className="tbl-head first:rounded-none last:rounded-none">{h}</th>
                ))}</tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {items.map((u,i)=>(
                  <tr key={u.id} className="hover:bg-navy-50/30 transition-colors">
                    <td className="tbl-cell text-gray-400 text-xs">{i+1}</td>
                    <td className="tbl-cell">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 bg-gradient-to-br from-cyan-400 to-cyan-600 rounded-full flex items-center justify-center text-white text-[10px] font-black flex-shrink-0 shadow-cyan">
                          {u.nombre?.[0]}{u.apellidos?.[0]}
                        </div>
                        <p className="font-semibold text-gray-800 text-xs whitespace-nowrap">{u.nombre} {u.apellidos}</p>
                      </div>
                    </td>
                    <td className="tbl-cell text-xs text-gray-500">{u.email}</td>
                    <td className="tbl-cell">
                      <span className={`badge capitalize ${ROL_STYLE[u.rol]||'bg-gray-100 text-gray-600'}`}>{u.rol}</span>
                    </td>
                    <td className="tbl-cell text-xs text-gray-500">
                      <p>{u.cargo||'—'}</p>
                      {u.unidad && <p className="text-[10px] text-gray-400">{u.unidad}</p>}
                    </td>
                    <td className="tbl-cell">
                      <span className={`badge ${u.activo?'bg-emerald-100 text-emerald-700':'bg-gray-100 text-gray-500'}`}>
                        {u.activo?'Activo':'Inactivo'}
                      </span>
                    </td>
                    <td className="tbl-cell">
                      <div className="flex gap-1">
                        <button className="btn-icon-sm bg-amber-500 text-white hover:bg-amber-600"><Edit2 size={11}/></button>
                        <button onClick={()=>setDel(u)} className="btn-icon-sm bg-red-500 text-white hover:bg-red-600"><Trash2 size={11}/></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      }

      <Modal open={modal} onClose={()=>setModal(false)} title="Nuevo usuario">
        <UserForm onSuccess={()=>{setModal(false);fetch()}}/>
      </Modal>
      <ConfirmModal open={!!del} onClose={()=>setDel(null)}
        onConfirm={async()=>{await usuariosApi.remove(del.id);setDel(null);fetch()}}
        title="Eliminar usuario" message={`¿Eliminar a "${del?.nombre} ${del?.apellidos}"?`}/>
    </div>
  )
}

function UserForm({ onSuccess }) {
  const [f, setF] = useState({nombre:'',apellidos:'',email:'',rol:'estudiante',cargo:'',unidad:''})
  const submit = async () => {
    try { await usuariosApi.create(f); onSuccess() } catch {}
  }
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Nombre" required><input className="field" value={f.nombre} onChange={e=>setF({...f,nombre:e.target.value})}/></Field>
        <Field label="Apellidos" required><input className="field" value={f.apellidos} onChange={e=>setF({...f,apellidos:e.target.value})}/></Field>
      </div>
      <Field label="Email" required><input type="email" className="field" value={f.email} onChange={e=>setF({...f,email:e.target.value})}/></Field>
      <Field label="Rol">
        <select className="select" value={f.rol} onChange={e=>setF({...f,rol:e.target.value})}>
          {['admin','secretaria','estudiante','docente'].map(r=><option key={r} value={r} className="capitalize">{r}</option>)}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Cargo"><input className="field" value={f.cargo} onChange={e=>setF({...f,cargo:e.target.value})}/></Field>
        <Field label="Unidad"><input className="field" value={f.unidad} onChange={e=>setF({...f,unidad:e.target.value})}/></Field>
      </div>
      <button onClick={submit} className="w-full btn-primary justify-center">Crear usuario</button>
    </div>
  )
}

export default InstitucionesPage
