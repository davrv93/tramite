import { useEffect, useState } from 'react'
import { RefreshCw, Shield, Download } from 'lucide-react'
import { auditoriaApi, reportesApi } from '../services/api'
import { Spinner, Field } from '../components/UI'
import { saveBlob } from '../components/DocumentViewer'

export default function AuditoriaPage() {
  const [rows,setRows] = useState([])
  const [loading,setLoading] = useState(true)
  const [filters,setFilters] = useState({ fecha_desde:'', fecha_hasta:'', responsable:'' })
  const fetch = () => { setLoading(true); auditoriaApi.list(filters).then(r=>setRows(r.data?.data||[])).finally(()=>setLoading(false)) }
  useEffect(()=>{ fetch() },[])
  const exportar = async () => { const r = await reportesApi.auditoriaExcel(filters); saveBlob(r.data, 'auditoria_lamb.xls') }
  return (
    <div className="page animate-fade">
      <div className="card flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-navy-900 rounded-xl flex items-center justify-center text-white"><Shield size={18}/></div>
          <div><h2 className="font-bold text-gray-800">Auditoría</h2><p className="text-xs text-gray-400">Eventos de login, adjuntos, requisitos, etapas, consejo y firmas</p></div>
        </div>
        <div className="flex gap-2"><button onClick={exportar} className="btn-ghost btn-sm"><Download size={13}/> Excel</button><button onClick={fetch} className="btn-ghost btn-sm"><RefreshCw size={13}/></button></div>
      </div>
      <div className="card grid grid-cols-1 md:grid-cols-4 gap-3">
        <Field label="Desde"><input type="date" className="field" value={filters.fecha_desde} onChange={e=>setFilters({...filters,fecha_desde:e.target.value})}/></Field>
        <Field label="Hasta"><input type="date" className="field" value={filters.fecha_hasta} onChange={e=>setFilters({...filters,fecha_hasta:e.target.value})}/></Field>
        <Field label="Usuario / acción / entidad"><input className="field" value={filters.responsable} onChange={e=>setFilters({...filters,responsable:e.target.value})} placeholder="Buscar…"/></Field>
        <div className="flex items-end"><button onClick={fetch} className="btn-primary w-full justify-center">Filtrar</button></div>
      </div>
      {loading ? <div className="flex justify-center py-16"><Spinner size={36}/></div> : (
        <div className="card p-0 overflow-hidden">
          <table className="w-full">
            <thead><tr>{['Fecha','Usuario','Entidad','Acción','Detalle'].map(h=><th key={h} className="tbl-head first:rounded-none last:rounded-none">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-gray-50">
              {rows.length === 0 ? <tr><td colSpan={5} className="tbl-cell text-center text-gray-400 py-10">Sin eventos</td></tr> : rows.map(r => (
                <tr key={r.id} className="hover:bg-navy-50/30">
                  <td className="tbl-cell text-xs text-gray-500 whitespace-nowrap">{new Date(r.created_at).toLocaleString('es-PE')}</td>
                  <td className="tbl-cell text-xs text-gray-700">{r.nombre ? `${r.nombre} ${r.apellidos}` : 'Sistema'}<p className="text-[10px] text-gray-400">{r.email}</p></td>
                  <td className="tbl-cell text-xs text-gray-500">{r.entidad} #{r.entidad_id || '—'}</td>
                  <td className="tbl-cell"><span className="badge bg-cyan-100 text-cyan-700">{r.accion}</span></td>
                  <td className="tbl-cell text-xs text-gray-600">{r.detalle || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
