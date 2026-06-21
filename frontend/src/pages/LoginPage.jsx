import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, Eye, EyeOff, Loader2, Lock, User } from 'lucide-react'
import { authApi, sistemaApi } from '../services/api'
import lambLogo from '../assets/lamb-logo.png'
import campusLima from '../assets/campus-lima-2026.png'

export default function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState({ username: '', password: '' })
  const [showPass, setShowPass] = useState(false)
  const [loading, setLoading] = useState(false)
  const [statusLoading, setStatusLoading] = useState(true)
  const [systemStatus, setSystemStatus] = useState({ enabled: true, message: '' })
  const [error, setError] = useState('')
  const [recovery, setRecovery] = useState({ open:false, email:'', token:'', password:'', result:null, busy:false })
  const [provider, setProvider] = useState({ mode:'local', oauth2:{ enabled:false } })
  const [oauthBusy, setOauthBusy] = useState(false)

  useEffect(() => {
    let mounted = true
    sistemaApi.status()
      .then(({ data }) => {
        if (mounted) setSystemStatus({ enabled: data.enabled !== false, message: data.message || '' })
      })
      .catch(() => {
        if (mounted) setSystemStatus({ enabled: true, message: '' })
      })
      .finally(() => mounted && setStatusLoading(false))
    authApi.providerConfig().then(({data}) => { if (mounted) setProvider(data) }).catch(() => {})
    return () => { mounted = false }
  }, [])


  const handleOAuth = async () => {
    setError('')
    if (!systemStatus.enabled) { setError(systemStatus.message || 'El sistema se encuentra temporalmente inhabilitado.'); return }
    setOauthBusy(true)
    try {
      const { data } = await authApi.oauthLoginUrl()
      if (!data?.url) throw new Error('OAuth2 no devolvió URL de inicio')
      window.location.href = data.url
    } catch (e) {
      setError(e?.response?.data?.message || e.message || 'No se pudo iniciar OAuth2 institucional.')
      setOauthBusy(false)
    }
  }

  const handleSubmit = async e => {
    e.preventDefault()
    setError('')
    if (!systemStatus.enabled) {
      setError(systemStatus.message || 'El sistema se encuentra temporalmente inhabilitado.')
      return
    }
    setLoading(true)
    try {
      const { user } = await login(form.username, form.password)
      navigate(['admin','secretaria','secretaria_general','director_escuela','finanzas','registro_academico','consejo_facultad','consejo_universitario','rectorado'].includes(user.rol) ? '/admin/bandeja' : '/dashboard')
    } catch (ex) {
      const msg = ex?.response?.data?.message || 'Credenciales incorrectas. Verifica tu usuario y contraseña institucional.'
      setError(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-navy-950">
      <img src={campusLima} alt="Campus Lima" className="absolute inset-0 h-full w-full object-cover" />
      <div className="absolute inset-0 bg-gradient-to-r from-navy-950/35 via-navy-900/30 to-navy-950/90" />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_18%_88%,rgba(255,255,255,.26)_0_1px,transparent_1px)] [background-size:18px_18px] opacity-30" />
      <div className="absolute right-0 top-0 h-72 w-72 rounded-bl-[96px] bg-navy-950/70 backdrop-blur-[1px]" />
      <div className="absolute left-0 top-0 h-44 w-[460px] max-w-[78vw] rounded-br-[72px] bg-navy-950/90 shadow-2xl shadow-navy-950/40">
        <div className="flex h-full items-center px-8 sm:px-12">
          <img src={lambLogo} alt="LAMB University" className="h-20 w-auto object-contain sm:h-24" />
        </div>
      </div>

      <main className="relative z-10 flex min-h-screen items-center justify-center px-4 py-28 sm:px-8 lg:justify-end lg:pr-[7vw]">
        <section className="w-full max-w-[460px] rounded-[28px] border border-white/70 bg-white/95 p-7 shadow-2xl shadow-navy-950/35 backdrop-blur-md sm:p-10">
          <div className="mb-8 text-center">
            <h1 className="text-3xl font-black leading-tight tracking-[-.03em] text-navy-900 sm:text-4xl">
              Sistema de tramites Lamb
            </h1>
            <div className="mx-auto mt-7 flex h-px w-full items-center justify-center bg-slate-200">
              <span className="h-1 w-14 rounded-full bg-gold-500" />
            </div>
          </div>

          {!statusLoading && !systemStatus.enabled && (
            <div className="mb-5 flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
              <AlertTriangle size={18} className="mt-0.5 flex-shrink-0" />
              <div>
                <p className="font-extrabold">Sistema inhabilitado</p>
                <p className="mt-0.5 text-xs leading-relaxed">{systemStatus.message || 'El acceso se encuentra temporalmente suspendido.'}</p>
              </div>
            </div>
          )}

          {provider?.oauth2?.password_grant_enabled && (
            <div className="mb-5 rounded-2xl border border-cyan-100 bg-cyan-50 p-3 text-xs leading-relaxed text-cyan-800">
              Ingresa con tu usuario institucional UPeU. La validación se realiza contra OAuth y luego se sincronizan tus datos académicos.
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="mb-2 block text-sm font-semibold text-slate-700">Usuario institucional</label>
              <div className="relative">
                <User size={19} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={form.username}
                  onChange={e => setForm({ ...form, username: e.target.value })}
                  className="field h-12 bg-white pl-12 text-base"
                  placeholder="marioccallo"
                  required
                  autoComplete="username"
                  disabled={loading}
                />
              </div>
            </div>

            <div>
              <label className="mb-2 block text-sm font-semibold text-slate-700">Contraseña</label>
              <div className="relative">
                <Lock size={19} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  type={showPass ? 'text' : 'password'}
                  value={form.password}
                  onChange={e => setForm({ ...form, password: e.target.value })}
                  className="field h-12 bg-white pl-12 pr-12 text-base"
                  placeholder="••••••••••••"
                  required
                  autoComplete="current-password"
                  disabled={loading}
                />
                <button
                  type="button"
                  onClick={() => setShowPass(!showPass)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-500 transition-colors hover:text-navy-900"
                  aria-label={showPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                >
                  {showPass ? <EyeOff size={19} /> : <Eye size={19} />}
                </button>
              </div>
              <div className="mt-3 text-right">
                <button type="button" onClick={()=>setRecovery({ open:true, email:form.username, token:'', password:'', result:null, busy:false })} className="text-sm font-semibold text-primary-700 hover:underline">¿Olvidaste tu contraseña?</button>
              </div>
            </div>

            {error && (
              <div className="flex gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
                <AlertTriangle size={17} className="mt-0.5 flex-shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading || statusLoading || !systemStatus.enabled}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-5 py-4 text-base font-extrabold text-white shadow-navy transition-all hover:bg-navy-800 active:bg-navy-950 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? <><Loader2 size={18} className="animate-spin" /> Validando OAuth...</> : (provider?.oauth2?.password_grant_enabled ? 'Ingresar con OAuth UPeU' : 'Iniciar sesión')}
            </button>

            {provider?.oauth2?.enabled && provider?.oauth2?.login_flow !== 'password' && (
              <button
                type="button"
                disabled={oauthBusy || statusLoading || !systemStatus.enabled}
                onClick={handleOAuth}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-navy-900 bg-white px-5 py-4 text-base font-extrabold text-navy-900 transition-all hover:bg-navy-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {oauthBusy ? <><Loader2 size={18} className="animate-spin" /> Redirigiendo...</> : 'Ingresar con redirección OAuth UPeU'}
              </button>
            )}
          </form>

          {recovery.open && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <div className="absolute inset-0 bg-navy-950/70 backdrop-blur-sm" onClick={()=>setRecovery({ open:false, email:'', token:'', password:'', result:null, busy:false })}/>
              <div className="relative w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
                <h2 className="text-lg font-black text-navy-900">Recuperar contraseña</h2>
                <p className="mt-1 text-xs text-slate-500">Modo demo: el backend genera un token visible. En producción este token se enviaría al correo institucional.</p>
                <div className="mt-5 space-y-3">
                  <input className="field" placeholder="correo institucional" value={recovery.email} onChange={e=>setRecovery({...recovery,email:e.target.value})}/>
                  <button type="button" disabled={recovery.busy} onClick={async()=>{ setRecovery(r=>({...r,busy:true,result:null})); try { const res=await authApi.forgotPassword(recovery.email); setRecovery(r=>({...r,busy:false,result:res.data,token:res.data.token||r.token})) } catch(e){ setRecovery(r=>({...r,busy:false,result:{message:e?.response?.data?.message||'No se pudo generar token'}})) } }} className="w-full btn-primary justify-center">Generar token</button>
                  {recovery.result && <div className="rounded-xl bg-cyan-50 border border-cyan-100 p-3 text-xs text-cyan-800"><p>{recovery.result.message}</p>{recovery.result.token && <p className="mt-2 font-mono break-all"><b>Token:</b> {recovery.result.token}</p>}</div>}
                  <input className="field" placeholder="token de recuperación" value={recovery.token} onChange={e=>setRecovery({...recovery,token:e.target.value})}/>
                  <input className="field" type="password" placeholder="nueva contraseña" value={recovery.password} onChange={e=>setRecovery({...recovery,password:e.target.value})}/>
                  <button type="button" disabled={recovery.busy} onClick={async()=>{ setRecovery(r=>({...r,busy:true})); try { const res=await authApi.resetPassword(recovery.token,recovery.password); alert(res.data.message); setRecovery({ open:false, email:'', token:'', password:'', result:null, busy:false }) } catch(e){ alert(e?.response?.data?.message||'No se pudo cambiar contraseña'); setRecovery(r=>({...r,busy:false})) } }} className="w-full btn-teal justify-center">Cambiar contraseña</button>
                </div>
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  )
}
