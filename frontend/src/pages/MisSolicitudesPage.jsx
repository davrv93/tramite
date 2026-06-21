import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Eye, Plus, Search, Clock, Filter } from 'lucide-react'
import { solicitudesApi } from '../services/api'
import { StatusBadge, ProgressBar, Spinner, EmptyState } from '../components/UI'

const ESTADOS = [
  {val:'',         label:'Todos'},
  {val:'enviada',  label:'Enviada'},
  {val:'en_proceso',label:'En Proceso'},
  {val:'en_revision',label:'En Revisión'},
  {val:'aprobada', label:'Aprobada'},
  {val:'emitida',  label:'Emitida'},
]

export default function MisSolicitudesPage() {
  const navigate = useNavigate()
  const [rows, setRows]     = useState([])
  const [loading, setLoading] = useState(true)
  const [estado, setEstado] = useState('')
  const [buscar, setBuscar] = useState('')
  const [page, setPage]     = useState(1)
  const [meta, setMeta]     = useState({})

  useEffect(() => {
    setLoading(true)
    solicitudesApi.list({ estudiante_id:1, estado, buscar, page })
      .then(r => { setRows(r.data.data||[]); setMeta(r.data) })
      .catch(()=>{}).finally(()=>setLoading(false))
  }, [estado, buscar, page])

  return (
    <div className="page animate-fade">
      {/* Mini hero */}
      <div className="relative rounded-2xl overflow-hidden hero-gradient text-white px-6 py-7">
        <div className="absolute -top-8 -right-8 w-36 h-36 border border-white/5 rounded-full"/>
        <div className="absolute bottom-0 right-0 w-24 h-24 bg-cyan-400/10 rounded-full blur-2xl"/>
        <p className="text-white/50 text-xs mb-1">Portal Estudiantil · UPeU Lima</p>
        <h2 className="text-2xl font-black mb-1">Mis Solicitudes</h2>
        <p className="text-white/60 text-sm">Seguimiento de todos tus trámites académicos</p>
      </div>

      {/* Filter bar */}
      <div className="card flex items-center gap-3 flex-wrap">
        <div className="flex gap-1.5 flex-wrap flex-1">
          {ESTADOS.map(e => (
            <button key={e.val} onClick={() => {setEstado(e.val);setPage(1)}}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-all
                ${estado===e.val
                  ? 'bg-navy-900 text-white border-navy-900 shadow-navy'
                  : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300 hover:bg-gray-50'}`}>
              {e.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/>
            <input className="field pl-8 py-2 text-xs w-48" placeholder="Buscar solicitud…"
              value={buscar} onChange={e=>{setBuscar(e.target.value);setPage(1)}}/>
          </div>
          <button onClick={()=>navigate('/nueva-solicitud')} className="btn-teal btn-sm">
            <Plus size={13}/> Nueva
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="card p-0 overflow-hidden">
        {loading ? (
          <div className="flex justify-center py-16"><Spinner size={36}/></div>
        ) : rows.length === 0 ? (
          <EmptyState icon={<Filter size={28}/>} title="Sin solicitudes"
            desc="No hay solicitudes con estos filtros."
            action={<button onClick={()=>navigate('/nueva-solicitud')} className="btn-teal"><Plus size={14}/>Nueva solicitud</button>}/>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-gray-100">
                    {['Código','Documento','Fecha','Estado','Progreso','Fecha Est.',''].map(h => (
                      <th key={h} className="tbl-head first:rounded-none last:rounded-none">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {rows.map(s => (
                    <tr key={s.id} className="hover:bg-navy-50/30 transition-colors">
                      <td className="tbl-cell font-mono text-xs text-gray-400">{s.codigo_solicitud}</td>
                      <td className="tbl-cell">
                        <p className="text-sm font-semibold text-gray-800">{s.documento}</p>
                        <p className="text-xs text-gray-400">{s.categoria}</p>
                      </td>
                      <td className="tbl-cell text-xs text-gray-500 whitespace-nowrap">
                        {new Date(s.created_at).toLocaleDateString('es-PE',{day:'2-digit',month:'short',year:'numeric'})}
                      </td>
                      <td className="tbl-cell"><StatusBadge estado={s.estado}/></td>
                      <td className="tbl-cell min-w-[110px]"><ProgressBar value={s.progreso}/></td>
                      <td className="tbl-cell text-xs text-gray-500 whitespace-nowrap flex items-center gap-1">
                        <Clock size={11} className="flex-shrink-0"/>
                        {s.fecha_estimada ? new Date(s.fecha_estimada).toLocaleDateString('es-PE',{day:'2-digit',month:'short'}) : '—'}
                      </td>
                      <td className="tbl-cell">
                        <button onClick={()=>navigate(`/solicitudes/${s.id}`)}
                          className="btn-icon bg-cyan-500 text-white hover:bg-cyan-600"><Eye size={13}/></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {meta.last_page > 1 && (
              <div className="px-5 py-3.5 flex items-center justify-between border-t border-gray-100 bg-gray-50/50">
                <p className="text-xs text-gray-500">{rows.length} de {meta.total} solicitudes</p>
                <div className="flex gap-1">
                  {Array.from({length:meta.last_page},(_,i)=>i+1).map(p => (
                    <button key={p} onClick={()=>setPage(p)}
                      className={`btn-icon-sm text-xs font-semibold ${p===page?'bg-navy-900 text-white':'bg-white border border-gray-200 text-gray-600'}`}>
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
