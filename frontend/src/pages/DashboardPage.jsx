import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, List, CreditCard, Eye, Clock, CheckCircle2, AlertCircle, Info, HelpCircle, MessageCircle } from 'lucide-react'
import { dashboardApi, notificacionesApi } from '../services/api'
import { useAuth } from '../context/AuthContext'
import { StatusBadge, Spinner, ProgressBar } from '../components/UI'

export default function DashboardPage() {
  const { user, estudiante } = useAuth()
  const navigate = useNavigate()
  const [data, setData]     = useState(null)
  const [loading, setLoading] = useState(true)

  const load = () => dashboardApi.get(estudiante?.id).then(r => setData(r.data)).catch(() => {}).finally(() => setLoading(false))
  useEffect(() => { load() }, [estudiante?.id])
  const marcarTodas = async () => { await notificacionesApi.marcarTodas(user?.id); await load() }
  const soporte = () => navigate('/ayuda')

  const nombre = user?.nombre || 'Estudiante'

  const NOTIF_ICONS = {
    success: <CheckCircle2 size={15} className="text-emerald-500 flex-shrink-0 mt-0.5"/>,
    warning: <AlertCircle  size={15} className="text-amber-500 flex-shrink-0 mt-0.5"/>,
    error  : <AlertCircle  size={15} className="text-red-500 flex-shrink-0 mt-0.5"/>,
    info   : <Info         size={15} className="text-blue-500 flex-shrink-0 mt-0.5"/>,
  }

  if (loading) return <div className="flex items-center justify-center h-64"><Spinner size={36}/></div>

  return (
    <div className="page animate-fade">
      {/* ── Hero banner ── */}
      <div className="relative rounded-2xl overflow-hidden hero-gradient text-white" style={{minHeight:'140px'}}>
        {/* Decorative rings */}
        <div className="absolute -top-12 -right-12 w-56 h-56 border border-white/5 rounded-full"/>
        <div className="absolute -top-6  -right-6  w-40 h-40 border border-white/8 rounded-full"/>
        <div className="absolute bottom-0 right-0 w-32 h-32 bg-cyan-500/10 rounded-full blur-2xl"/>
        <div className="absolute top-0 left-1/3 w-48 h-48 bg-blue-500/5 rounded-full blur-3xl"/>

        <div className="relative p-6 md:p-7 flex items-center justify-between">
          <div>
            <p className="text-white/60 text-sm font-medium mb-1">Portal Estudiantil · UPeU Lima</p>
            <h2 className="text-3xl font-black mb-2">¡Hola, {nombre}!</h2>
            <p className="text-white/60 text-sm max-w-md leading-relaxed">
              Bienvenido a Lamb Trámites. Solicita, da seguimiento y gestiona todos tus documentos académicos.
            </p>
          </div>
          {/* Quick stats pills */}
          <div className="hidden md:flex flex-col gap-2 mr-4">
            {[
              { label:'Solicitudes', val: data?.stats?.total || 0 },
              { label:'En proceso',  val: data?.stats?.en_proceso || 0 },
            ].map(s => (
              <div key={s.label} className="bg-white/10 backdrop-blur rounded-xl px-4 py-2 text-right">
                <p className="text-white font-black text-xl leading-tight">{s.val}</p>
                <p className="text-white/50 text-[11px]">{s.label}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── Grid ── */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 space-y-5">
          {/* Quick actions */}
          <section>
            <h3 className="text-sm font-bold text-gray-700 mb-3">Acciones rápidas</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 stagger">
              <QuickCard
                icon={<Plus size={22}/>} iconBg="bg-cyan-500" iconShadow="shadow-cyan"
                title="Nueva Solicitud" desc="Solicitar un nuevo documento o trámite"
                onClick={() => navigate('/nueva-solicitud')}
              />
              <QuickCard
                icon={<List size={22}/>} iconBg="bg-navy-900" iconShadow="shadow-navy"
                title="Mis Solicitudes" desc="Seguimiento de todos tus trámites"
                onClick={() => navigate('/mis-solicitudes')}
              />
              <QuickCard
                icon={<CreditCard size={22}/>} iconBg="bg-gold-500"
                title="Pagos Pendientes" desc="Completar transacciones pendientes"
                badge={data?.stats?.pagos_pendientes || 0}
                onClick={() => navigate('/pagos')}
              />
            </div>
          </section>

          {/* Recent requests table */}
          <section className="card p-0 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <h3 className="font-bold text-gray-800 text-sm">Mis solicitudes recientes</h3>
              <button onClick={() => navigate('/mis-solicitudes')}
                className="text-primary-600 text-xs font-semibold hover:text-primary-700 hover:underline transition-colors">
                Ver todas →
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-gray-50">
                    {['Código','Documento','Fecha','Estado','Fecha Est.',''].map(h => (
                      <th key={h} className="tbl-head first:rounded-tl-none last:rounded-tr-none">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(data?.mis_solicitudes || []).length === 0 ? (
                    <tr><td colSpan={6} className="tbl-cell py-10 text-center text-gray-400">Sin solicitudes aún</td></tr>
                  ) : (data?.mis_solicitudes || []).map(s => (
                    <tr key={s.id} className="border-b border-gray-50 hover:bg-gray-50/50 transition-colors">
                      <td className="tbl-cell font-mono text-xs text-gray-500">{s.codigo_solicitud}</td>
                      <td className="tbl-cell text-gray-700 font-medium text-xs max-w-[180px] truncate">{s.tipo_documento}</td>
                      <td className="tbl-cell text-xs text-gray-500">
                        {s.created_at ? new Date(s.created_at).toLocaleDateString('es-PE',{day:'2-digit',month:'short',year:'numeric'}) : '—'}
                      </td>
                      <td className="tbl-cell"><StatusBadge estado={s.estado}/></td>
                      <td className="tbl-cell text-xs text-gray-500 flex items-center gap-1">
                        <Clock size={11} className="flex-shrink-0"/>
                        {s.fecha_estimada ? new Date(s.fecha_estimada).toLocaleDateString('es-PE',{day:'2-digit',month:'short'}) : '—'}
                      </td>
                      <td className="tbl-cell">
                        <button onClick={() => navigate(`/solicitudes/${s.id}`)}
                          className="btn-icon bg-cyan-500 text-white hover:bg-cyan-600">
                          <Eye size={13}/>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Right column */}
        <div className="space-y-4">
          {/* Notifications */}
          <div className="card p-0 overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-gray-800">Notificaciones</span>
                {data?.notificaciones?.filter(n=>!n.leida).length > 0 && (
                  <span className="w-5 h-5 bg-red-500 text-white text-[10px] font-black rounded-full flex items-center justify-center">
                    {data.notificaciones.filter(n=>!n.leida).length}
                  </span>
                )}
              </div>
              <button onClick={marcarTodas} className="text-primary-600 text-xs font-semibold hover:underline">Leer todas</button>
            </div>
            <div className="divide-y divide-gray-50">
              {(data?.notificaciones || []).slice(0,5).map((n,i) => (
                <div key={n.id} className={`px-4 py-3.5 hover:bg-gray-50 cursor-pointer flex gap-3 transition-colors animate-fade`}
                  style={{animationDelay:`${i*.05}s`}}>
                  {NOTIF_ICONS[n.tipo] || NOTIF_ICONS.info}
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-gray-800 leading-snug">{n.titulo}</p>
                    <p className="text-[11px] text-gray-500 mt-0.5 truncate">{n.mensaje}</p>
                    <p className="text-[10px] text-gray-400 mt-1">
                      Hace {Math.max(0,Math.floor((Date.now()-new Date(n.created_at))/3600000))} horas
                    </p>
                  </div>
                  {!n.leida && <div className="w-1.5 h-1.5 bg-cyan-500 rounded-full mt-1.5 flex-shrink-0"/>}
                </div>
              ))}
            </div>
          </div>

          {/* Help */}
          <div className="card">
            <div className="flex items-center gap-2 mb-3.5">
              <HelpCircle size={15} className="text-navy-700"/>
              <h4 className="text-sm font-bold text-gray-800">Ayuda y soporte</h4>
            </div>
            <div className="space-y-1">
              {['Cómo Solicitar Documentos','Métodos de Pago','Rastrear Mi Solicitud','Contactar Soporte'].map(link => (
                <button key={link} onClick={()=>navigate('/ayuda')} className="w-full text-left text-xs text-gray-600 hover:text-primary-600 py-2 border-b border-gray-50 last:border-0 flex items-center justify-between group transition-colors">
                  {link} <span className="text-gray-300 group-hover:text-cyan-400 transition-colors">→</span>
                </button>
              ))}
            </div>
            <button onClick={soporte} className="w-full mt-4 bg-primary-700 hover:bg-primary-800 text-white text-xs font-bold py-3 rounded-xl transition-all flex items-center justify-center gap-2 shadow-navy">
              <MessageCircle size={14}/> Contactar Soporte
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function QuickCard({ icon, iconBg, iconShadow='', title, desc, badge, onClick }) {
  return (
    <button onClick={onClick}
      className="card text-left hover:shadow-lift hover:-translate-y-0.5 transition-all cursor-pointer relative group">
      {badge > 0 && (
        <span className="absolute top-3.5 right-3.5 w-5 h-5 bg-red-500 text-white text-[10px] font-black rounded-full flex items-center justify-center">
          {badge}
        </span>
      )}
      <div className={`w-11 h-11 ${iconBg} ${iconShadow} rounded-xl flex items-center justify-center text-white mb-3.5 group-hover:scale-105 transition-transform`}>
        {icon}
      </div>
      <p className="text-sm font-bold text-navy-900 mb-1">{title}</p>
      <p className="text-xs text-gray-500 leading-relaxed">{desc}</p>
    </button>
  )
}
