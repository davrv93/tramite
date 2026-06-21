import { useState } from 'react'
import { Outlet, useNavigate, useLocation } from 'react-router-dom'
import { LayoutDashboard, FileText, PlusCircle, CreditCard, HelpCircle, Settings, ChevronRight } from 'lucide-react'
import Navbar from './Navbar'
import { useAuth } from '../context/AuthContext'

const LINKS = [
  { icon: LayoutDashboard, label:'Dashboard',       path:'/dashboard' },
  { icon: FileText,        label:'Mis solicitudes', path:'/mis-solicitudes' },
  { icon: PlusCircle,      label:'Nueva solicitud', path:'/nueva-solicitud' },
  { icon: CreditCard,      label:'Pagos',           path:'/pagos' },
]

export default function StudentLayout() {
  const [open, setOpen]   = useState(false)
  const loc               = useLocation()
  const navigate          = useNavigate()
  const { user }          = useAuth()

  const isActive = p => loc.pathname === p || loc.pathname.startsWith(p + '/')

  return (
    <div className="flex flex-col h-screen overflow-hidden">
      <Navbar onMenuToggle={() => setOpen(!open)}/>
      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar */}
        <aside className={`
          ${open ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
          fixed lg:relative z-40 flex flex-col w-52 h-full
          sidebar-glow border-r border-white/5
          transition-transform duration-300 ease-in-out
        `}>
          {/* Section label */}
          <div className="px-4 pt-5 pb-2">
            <p className="text-white/25 text-[10px] font-bold uppercase tracking-[0.15em]">Portal Alumno</p>
          </div>

          <nav className="flex-1 px-3 space-y-0.5 overflow-y-auto py-1">
            {LINKS.map(({ icon: Icon, label, path }) => (
              <button key={path} onClick={() => { navigate(path); setOpen(false) }}
                className={`nav-item w-full ${isActive(path) ? 'active' : ''}`}>
                <span className="icon"><Icon size={16}/></span>
                {label}
              </button>
            ))}
          </nav>

          <div className="px-3 pb-4 pt-3 space-y-0.5 border-t border-white/10">
            <button onClick={() => navigate('/ayuda')} className="nav-item w-full"><span className="icon"><HelpCircle size={16}/></span>Ayuda</button>
            <button onClick={() => navigate('/configuracion')} className="nav-item w-full"><span className="icon"><Settings size={16}/></span>Configuración</button>
            {['admin','secretaria','secretaria_general','director_escuela','finanzas','registro_academico','consejo_facultad','consejo_universitario','rectorado'].includes(user?.rol) && (
              <button onClick={() => navigate('/admin/bandeja')}
                className="mt-2 w-full flex items-center gap-2 px-3.5 py-2 rounded-xl bg-cyan-500/20 text-cyan-400 text-xs font-semibold hover:bg-cyan-500/30 transition-colors">
                <ChevronRight size={14}/> Panel Admin
              </button>
            )}
          </div>
        </aside>

        {open && <div className="fixed inset-0 bg-black/50 z-30 lg:hidden backdrop-blur-sm" onClick={() => setOpen(false)}/>}

        <main className="flex-1 overflow-y-auto">
          <Outlet/>
        </main>
      </div>
    </div>
  )
}
