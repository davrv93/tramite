import { useState } from 'react'
import { Outlet, useNavigate, useLocation } from 'react-router-dom'
import {
  LayoutDashboard, Inbox, BookOpen, FileText, Building2,
  Users, Shield, Settings, ChevronDown, ChevronRight, BarChart2
} from 'lucide-react'
import Navbar from './Navbar'

const TOP = [
  { icon: LayoutDashboard, label:'Dashboard',         path:'/admin/bandeja' },
  { icon: Inbox,           label:'Gestión de trámites',path:'/admin/bandeja' },
]
const CATALOG = [
  { label:'Categorías / Servicios', path:'/admin/catalogo' },
]
const BOTTOM = [
  { icon: FileText,   label:'Plantillas',            path:'/admin/plantillas' },
  { icon: Building2,  label:'Instituciones externas', path:'/admin/instituciones' },
]
const USER_LINKS = [
  { label:'Usuarios', path:'/admin/usuarios' },
]

function NavItem({ icon: Icon, label, path, active, onClick }) {
  return (
    <button onClick={onClick} className={`nav-item w-full ${active ? 'active' : ''}`}>
      <span className="icon">{Icon && <Icon size={16}/>}</span>
      {label}
    </button>
  )
}

function Accordion({ icon: Icon, label, children, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div>
      <button onClick={() => setOpen(!open)} className="nav-item w-full justify-between">
        <span className="flex items-center gap-3">
          <span className="icon">{Icon && <Icon size={16}/>}</span>
          {label}
        </span>
        {open ? <ChevronDown size={13} className="text-white/30"/> : <ChevronRight size={13} className="text-white/30"/>}
      </button>
      {open && (
        <div className="ml-9 mt-0.5 space-y-0.5">
          {children}
        </div>
      )}
    </div>
  )
}

function SubItem({ label, path, active, onClick }) {
  return (
    <button onClick={onClick}
      className={`w-full text-left px-3 py-2 rounded-xl text-xs font-medium transition-all
        ${active ? 'text-cyan-400 bg-white/10' : 'text-white/45 hover:text-white/80 hover:bg-white/5'}`}>
      {label}
    </button>
  )
}

export default function AdminLayout() {
  const [open, setOpen] = useState(false)
  const loc             = useLocation()
  const navigate        = useNavigate()
  const isActive  = p   => loc.pathname === p || loc.pathname.startsWith(p + '/')

  return (
    <div className="flex flex-col h-screen overflow-hidden">
      <Navbar onMenuToggle={() => setOpen(!open)}/>
      <div className="flex flex-1 overflow-hidden">
        <aside className={`
          ${open ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
          fixed lg:relative z-40 flex flex-col w-56 h-full
          sidebar-glow border-r border-white/5
          transition-transform duration-300 ease-in-out
        `}>
          <div className="px-4 pt-5 pb-2">
            <p className="text-white/25 text-[10px] font-bold uppercase tracking-[0.15em]">Admin Panel</p>
          </div>

          <nav className="flex-1 px-3 space-y-0.5 overflow-y-auto py-1">
            {TOP.map(l => (
              <NavItem key={l.path+l.label} icon={l.icon} label={l.label} path={l.path}
                active={isActive(l.path)} onClick={() => { navigate(l.path); setOpen(false) }}/>
            ))}

            <Accordion icon={BookOpen} label="Catálogo de servicios" defaultOpen>
              {CATALOG.map(l => (
                <SubItem key={l.path} label={l.label} path={l.path} active={isActive(l.path)}
                  onClick={() => { navigate(l.path); setOpen(false) }}/>
              ))}
            </Accordion>

            {BOTTOM.map(l => (
              <NavItem key={l.path} icon={l.icon} label={l.label} path={l.path}
                active={isActive(l.path)} onClick={() => { navigate(l.path); setOpen(false) }}/>
            ))}

            <Accordion icon={Users} label="Gestión de usuarios">
              {USER_LINKS.map(l => (
                <SubItem key={l.path} label={l.label} path={l.path} active={isActive(l.path)}
                  onClick={() => { navigate(l.path); setOpen(false) }}/>
              ))}
            </Accordion>

            <NavItem icon={Shield} label="Auditoría" active={isActive('/admin/auditoria')} onClick={() => { navigate('/admin/auditoria'); setOpen(false) }}/>
          </nav>

          <div className="px-3 pb-4 pt-3 border-t border-white/10 space-y-0.5">
            <NavItem icon={Settings} label="Configuración" active={isActive('/admin/configuracion')} onClick={() => { navigate('/admin/configuracion'); setOpen(false) }}/>
            <button onClick={() => navigate('/dashboard')}
              className="w-full flex items-center gap-2 px-3.5 py-2 rounded-xl text-white/30 text-xs hover:text-white/60 hover:bg-white/5 transition-colors mt-1">
              ← Portal alumno
            </button>
          </div>
        </aside>

        {open && <div className="fixed inset-0 bg-black/50 z-30 lg:hidden backdrop-blur-sm" onClick={() => setOpen(false)}/>}

        <main className="flex-1 overflow-y-auto bg-[#f0f3f9]">
          <Outlet/>
        </main>
      </div>
    </div>
  )
}
