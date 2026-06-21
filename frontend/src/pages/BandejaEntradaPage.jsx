import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Download, Search, Eye, Send, FileText, Clock, CheckCircle2, AlertCircle, RefreshCw } from 'lucide-react'
import { solicitudesApi, dashboardApi, reportesApi } from '../services/api'
import { StatusBadge, PriorityBadge, ProgressBar, StatsCard, Spinner } from '../components/UI'
import { saveBlob } from '../components/DocumentViewer'

export default function BandejaEntradaPage() {
  const navigate = useNavigate()
  const [rows, setRows]   = useState([])
  const [loading, setLoading] = useState(true)
  const [stats, setStats] = useState({})
  const [filters, setFilters] = useState({ estado:'', campus:'', buscar:'' })
  const [page, setPage]   = useState(1)
  const [meta, setMeta]   = useState({})

  const fetchRows = () => {
    setLoading(true)
    solicitudesApi.list({ ...filters, page })
      .then(r => { setRows(r.data.data || []); setMeta(r.data) })
      .catch(() => {})
      .finally(() => setLoading(false))
  }

  useEffect(() => { fetchRows() }, [filters, page])
  useEffect(() => {
    dashboardApi.get(1).then(r => setStats(r.data.admin_stats || {})).catch(() => {})
  }, [])

  const STAT_CARDS = [
    { label:'Total', value: stats.total ?? 0, icon:<FileText size={18} className="text-navy-600"/>, iconBg:'bg-navy-100', color:'text-navy-900' },
    { label:'Pendientes', value: stats.pendientes ?? 0, icon:<Clock size={18} className="text-amber-500"/>, iconBg:'bg-amber-100', color:'text-amber-700' },
    { label:'En Revisión', value: stats.en_revision ?? 0, icon:<Eye size={18} className="text-blue-500"/>, iconBg:'bg-blue-100', color:'text-blue-700' },
    { label:'Aprobados', value: stats.aprobados ?? 0, icon:<CheckCircle2 size={18} className="text-emerald-500"/>, iconBg:'bg-emerald-100', color:'text-emerald-700' },
    { label:'Urgentes', value: stats.urgentes ?? 0, icon:<AlertCircle size={18} className="text-red-500"/>, iconBg:'bg-red-100', color:'text-red-700' },
  ]

  const exportCsv = async () => {
    const r = await reportesApi.solicitudesExcel(filters)
    saveBlob(r.data, 'solicitudes_lamb.xls')
  }
  const exportPdf = async () => {
    const r = await reportesApi.tramitesPdf(filters)
    saveBlob(r.data, 'reporte_tramites_lamb.pdf')
  }
  const ayuda = () => window.dispatchEvent(new CustomEvent('lamb-chat-open', { detail:{ message:'Necesito ayuda con la bandeja de trámites.' } }))
  const avanzarRapido = async (id) => { try { await solicitudesApi.avanzar(id, { observacion:'Avance rápido desde bandeja' }); fetchRows() } catch(e) { alert(e?.response?.data?.message || 'No se pudo avanzar') } }

  return (
    <div className="page animate-fade">
      {/* Header card */}
      <div className="card flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-navy-900 rounded-xl flex items-center justify-center text-white">
            <FileText size={18}/>
          </div>
          <div>
            <h2 className="font-bold text-gray-800">Gestión de Trámites</h2>
            <p className="text-xs text-gray-400">Bandeja de entrada · UPeU Lima</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={ayuda} className="btn-gold btn-sm">❓ Ayuda</button>
          <button onClick={fetchRows} className="btn-ghost btn-sm"><RefreshCw size={13}/> Actualizar</button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 stagger">
        {STAT_CARDS.map(s => <StatsCard key={s.label} {...s}/>)}
      </div>

      {/* Filters */}
      <div className="card">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-1.5">Estado</label>
            <select value={filters.estado} onChange={e => setFilters({...filters, estado:e.target.value})} className="select">
              <option value="">Todos los estados</option>
              {['enviada','en_proceso','en_revision','aprobada','rechazada','emitida'].map(v => (
                <option key={v} value={v}>{v.replace('_',' ')}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-1.5">Campus</label>
            <select value={filters.campus} onChange={e => setFilters({...filters, campus:e.target.value})} className="select">
              <option value="">Todos</option>
              {['Lima','Juliaca','Tarapoto'].map(v => <option key={v}>{v}</option>)}
            </select>
          </div>
          <div className="lg:col-span-2">
            <label className="block text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-1.5">Buscar</label>
            <div className="relative">
              <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400"/>
              <input className="field pl-9" placeholder="Nombre, código, documento…"
                value={filters.buscar} onChange={e => setFilters({...filters, buscar:e.target.value})}/>
            </div>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="card p-0 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <p className="font-bold text-gray-800 text-sm">Lista de solicitudes</p>
          <div className="flex gap-2">
            <button onClick={() => navigate('/nueva-solicitud')} className="btn-primary btn-sm">
              <Plus size={13}/> Nueva solicitud
            </button>
            <button onClick={exportCsv} className="btn-ghost btn-sm"><Download size={13}/> Excel</button><button onClick={exportPdf} className="btn-ghost btn-sm"><Download size={13}/> PDF</button>
          </div>
        </div>

        {loading
          ? <div className="flex justify-center py-16"><Spinner size={36}/></div>
          : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-gray-100">
                      {['#','Fecha','Nombre','Documento','Tipo','Campus','Progreso','Plazo','Prioridad','Estado','Acc.'].map(h => (
                        <th key={h} className="tbl-head first:rounded-none last:rounded-none">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {rows.length === 0
                      ? <tr><td colSpan={11} className="tbl-cell py-12 text-center text-gray-400">No se encontraron solicitudes</td></tr>
                      : rows.map((s, i) => {
                          const overdue = s.fecha_estimada && new Date(s.fecha_estimada) < new Date()
                          const dias    = s.fecha_estimada ? Math.ceil((new Date(s.fecha_estimada)-new Date())/86400000) : null
  return (
                            <tr key={s.id} className="hover:bg-navy-50/30 transition-colors group">
                              <td className="tbl-cell text-gray-400 text-xs">{(page-1)*15+i+1}</td>
                              <td className="tbl-cell text-xs text-gray-500 whitespace-nowrap">
                                {new Date(s.created_at).toLocaleDateString('es-PE',{day:'2-digit',month:'2-digit',year:'numeric'})}
                              </td>
                              <td className="tbl-cell">
                                <p className="text-xs font-semibold text-gray-800 whitespace-nowrap max-w-[140px] truncate">{s.nombre} {s.apellidos}</p>
                                <p className="text-[10px] text-gray-400">{s.programa}</p>
                              </td>
                              <td className="tbl-cell text-xs text-gray-600 max-w-[150px] truncate">{s.documento}</td>
                              <td className="tbl-cell text-xs text-gray-500">
                                {s.tipo_solicitud === 'en_linea' ? 'Online' : 'Presencial'}
                              </td>
                              <td className="tbl-cell">
                                <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full
                                  ${s.campus==='Lima'?'bg-blue-50 text-blue-700':s.campus==='Juliaca'?'bg-purple-50 text-purple-700':'bg-amber-50 text-amber-700'}`}>
                                  {s.campus}
                                </span>
                              </td>
                              <td className="tbl-cell min-w-[110px]"><ProgressBar value={s.progreso} height="h-1"/></td>
                              <td className="tbl-cell text-xs whitespace-nowrap">
                                {dias !== null
                                  ? <span className={`flex items-center gap-1 font-semibold ${overdue?'text-red-500':'text-gray-600'}`}>
                                      <Clock size={11}/>{overdue?'0':Math.max(0,dias)} días
                                    </span>
                                  : '—'}
                              </td>
                              <td className="tbl-cell"><PriorityBadge prioridad={s.prioridad}/></td>
                              <td className="tbl-cell"><StatusBadge estado={s.estado}/></td>
                              <td className="tbl-cell">
                                <div className="flex gap-1">
                                  <button onClick={() => navigate(`/admin/solicitudes/${s.id}`)}
                                    className="btn-icon-sm bg-cyan-500 text-white hover:bg-cyan-600">
                                    <Eye size={12}/>
                                  </button>
                                  <button onClick={() => avanzarRapido(s.id)} className="btn-icon-sm bg-gold-500 text-white hover:bg-gold-600" title="Avanzar etapa">
                                    <Send size={12}/>
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )
                        })
                    }
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              <div className="px-5 py-3.5 flex items-center justify-between border-t border-gray-100 bg-gray-50/50">
                <p className="text-xs text-gray-500">Mostrando {rows.length} de {meta.total||rows.length} solicitudes</p>
                <div className="flex items-center gap-1">
                  <button onClick={() => setPage(p => Math.max(1,p-1))} disabled={page===1}
                    className="btn-icon-sm bg-white border border-gray-200 text-gray-600 disabled:opacity-40">‹</button>
                  {Array.from({length:Math.min(5,meta.last_page||1)},(_,i)=>i+1).map(p => (
                    <button key={p} onClick={() => setPage(p)}
                      className={`btn-icon-sm font-semibold text-xs ${p===page?'bg-navy-900 text-white':'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
                      {p}
                    </button>
                  ))}
                  <button onClick={() => setPage(p=>p+1)} disabled={page===(meta.last_page||1)}
                    className="btn-icon-sm bg-white border border-gray-200 text-gray-600 disabled:opacity-40">›</button>
                </div>
              </div>
            </>
          )
        }
      </div>
    </div>
  )
}
