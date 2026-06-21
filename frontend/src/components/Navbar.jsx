import { Bell, ChevronDown, LogOut, Settings, User } from 'lucide-react'
import { useState, useEffect, useRef } from 'react'
import { useAuth } from '../context/AuthContext'
import { notificacionesApi } from '../services/api'
import { useNavigate } from 'react-router-dom'
import lambLogo from '../assets/lamb-logo.png'

const STAFF_ROLES = ['admin','secretaria','secretaria_general','director_escuela','finanzas','registro_academico','consejo_facultad','consejo_universitario','rectorado']

export default function Navbar({ onMenuToggle }) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [notifs, setNotifs]       = useState([])
  const [noLeidas, setNoLeidas]   = useState(0)
  const [showN, setShowN]         = useState(false)
  const [showU, setShowU]         = useState(false)
  const nRef = useRef(); const uRef = useRef()

  const loadNotifs = () => {
    if (!user?.id) return
    notificacionesApi.list(user.id)
      .then(r => { setNotifs(r.data.data || []); setNoLeidas(r.data.no_leidas || 0) })
      .catch(() => {})
  }

  useEffect(() => { loadNotifs() }, [user?.id])

  // close on outside click
  useEffect(() => {
    const h = e => {
      if (nRef.current && !nRef.current.contains(e.target)) setShowN(false)
      if (uRef.current && !uRef.current.contains(e.target)) setShowU(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])

  const NOTIF_COLOR = { success:'bg-emerald-500', warning:'bg-amber-500', info:'bg-blue-500', error:'bg-red-500' }

  return (
    <nav className="h-14 bg-navy-950 border-b border-white/5 flex items-center justify-between px-4 flex-shrink-0 z-50">
      {/* Brand */}
      <div className="flex items-center gap-3">
        <button onClick={onMenuToggle} className="lg:hidden w-8 h-8 flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 rounded-lg transition-colors">
          <svg width="18" height="14" viewBox="0 0 18 14" fill="currentColor">
            <rect width="18" height="2" rx="1"/><rect y="6" width="18" height="2" rx="1"/><rect y="12" width="18" height="2" rx="1"/>
          </svg>
        </button>
        <div className="flex items-center gap-2.5">
          <img src={lambLogo} alt="LAMB University" className="h-9 w-auto object-contain" />
        </div>
      </div>

      {/* Right */}
      <div className="flex items-center gap-2">
        {/* Notif */}
        <div className="relative" ref={nRef}>
          <button onClick={() => { setShowN(!showN); setShowU(false) }}
            className="relative w-9 h-9 flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 rounded-xl transition-colors">
            <Bell size={17}/>
            {noLeidas > 0 && (
              <span className="absolute top-1 right-1 w-4 h-4 bg-red-500 rounded-full text-[9px] font-black text-white flex items-center justify-center leading-none">
                {noLeidas > 9 ? '9+' : noLeidas}
              </span>
            )}
          </button>

          {showN && (
            <div className="absolute right-0 top-11 w-80 bg-white rounded-2xl shadow-2xl border border-gray-100 z-50 overflow-hidden animate-scale">
              <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
                <span className="font-bold text-sm text-gray-800">Notificaciones</span>
                {noLeidas > 0 && (
                  <span className="bg-red-500 text-white text-[10px] px-2 py-0.5 rounded-full font-bold">{noLeidas} nuevas</span>
                )}
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-gray-50/80">
                {notifs.length === 0
                  ? <div className="py-8 text-center text-gray-400 text-sm">Sin notificaciones</div>
                  : notifs.slice(0,6).map(n => (
                    <div key={n.id} className={`px-4 py-3 hover:bg-gray-50 cursor-pointer flex items-start gap-3 ${!n.leida ? 'bg-blue-50/40' : ''}`}>
                      <div className={`w-2 h-2 rounded-full mt-2 flex-shrink-0 ${NOTIF_COLOR[n.tipo] || 'bg-gray-400'}`}/>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-gray-800 leading-snug">{n.titulo}</p>
                        <p className="text-xs text-gray-500 mt-0.5 truncate">{n.mensaje}</p>
                        <p className="text-[10px] text-gray-400 mt-1">
                          Hace {Math.max(0, Math.floor((Date.now() - new Date(n.created_at)) / 3600000))} horas
                        </p>
                      </div>
                    </div>
                  ))
                }
              </div>
              <div className="px-4 py-2.5 border-t border-gray-100 bg-gray-50/50">
                <button onClick={async()=>{ await notificacionesApi.marcarTodas(user?.id); loadNotifs() }} className="text-primary-600 text-xs font-semibold hover:underline w-full text-center">
                  Marcar todas como leídas
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Divider */}
        <div className="w-px h-6 bg-white/10 mx-1"/>

        {/* User */}
        <div className="relative" ref={uRef}>
          <button onClick={() => { setShowU(!showU); setShowN(false) }}
            className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl hover:bg-white/10 transition-colors">
            <div className="w-7 h-7 rounded-full bg-gradient-to-br from-cyan-400 to-cyan-600 flex items-center justify-center text-white text-[11px] font-black flex-shrink-0 shadow">
              {user?.nombre?.[0]}{user?.apellidos?.[0]}
            </div>
            <div className="text-left hidden sm:block">
              <p className="text-white text-xs font-semibold leading-tight">{user?.nombre} {user?.apellidos}</p>
              <p className="text-white/40 text-[10px] leading-tight">{user?.cargo || 'Universidad sede'}</p>
            </div>
            <ChevronDown size={13} className="text-white/40 hidden sm:block"/>
          </button>

          {showU && (
            <div className="absolute right-0 top-11 w-52 bg-white rounded-2xl shadow-2xl border border-gray-100 z-50 overflow-hidden animate-scale">
              <div className="px-4 py-3 bg-gray-50 border-b border-gray-100">
                <p className="text-xs font-bold text-gray-800">{user?.nombre} {user?.apellidos}</p>
                <p className="text-xs text-gray-500 truncate">{user?.email}</p>
                <span className="inline-block mt-1 text-[10px] bg-navy-100 text-navy-700 font-semibold px-2 py-0.5 rounded-full capitalize">
                  {user?.rol}
                </span>
              </div>
              <div className="py-1">
                <button onClick={()=>{ setShowU(false); navigate('/perfil') }} className="w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2.5">
                  <User size={14} className="text-gray-400"/> Mi perfil
                </button>
                <button onClick={()=>{ setShowU(false); navigate(STAFF_ROLES.includes(user?.rol) ? '/admin/configuracion' : '/configuracion') }} className="w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2.5">
                  <Settings size={14} className="text-gray-400"/> Configuración
                </button>
                <div className="h-px bg-gray-100 my-1"/>
                <button onClick={() => { logout(); navigate('/login') }}
                  className="w-full text-left px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 flex items-center gap-2.5">
                  <LogOut size={14}/> Cerrar sesión
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </nav>
  )
}
