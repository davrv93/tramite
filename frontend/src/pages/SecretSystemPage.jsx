import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Loader2, Power, ShieldCheck } from 'lucide-react'
import { sistemaApi } from '../services/api'
import lambLogo from '../assets/lamb-logo.png'

export default function SecretSystemPage() {
  const [secret, setSecret] = useState(localStorage.getItem('lamb_secret_control_key') || '')
  const [status, setStatus] = useState(null)
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const load = async (code = secret) => {
    if (!code.trim()) return
    setLoading(true); setError(''); setMessage('')
    try {
      const { data } = await sistemaApi.secretStatus(code.trim())
      setStatus(data)
      localStorage.setItem('lamb_secret_control_key', code.trim())
    } catch (e) {
      setStatus(null)
      setError(e?.response?.data?.message || 'Clave secreta inválida o servicio no disponible.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { if (secret) load(secret) }, [])

  const toggle = async enabled => {
    setSaving(true); setError(''); setMessage('')
    try {
      const { data } = await sistemaApi.secretToggle({ secret: secret.trim(), enabled })
      setStatus(data)
      setMessage(enabled ? 'Sistema habilitado correctamente.' : 'Sistema inhabilitado correctamente.')
    } catch (e) {
      setError(e?.response?.data?.message || 'No se pudo actualizar el estado del sistema.')
    } finally {
      setSaving(false)
    }
  }

  const enabled = status?.enabled !== false

  return (
    <div className="min-h-screen bg-slate-950 px-4 py-10 text-white">
      <div className="mx-auto max-w-3xl">
        <div className="mb-8 flex items-center gap-4">
          <img src={lambLogo} className="h-14 w-auto" alt="LAMB University" />
          <div>
            <p className="text-xs font-bold uppercase tracking-[.25em] text-gold-400">Ruta secreta</p>
            <h1 className="text-2xl font-black">Control de disponibilidad del sistema</h1>
          </div>
        </div>

        <div className="rounded-3xl border border-white/10 bg-white/10 p-6 shadow-2xl backdrop-blur">
          <div className="mb-6 flex items-start gap-3 rounded-2xl border border-cyan-300/20 bg-cyan-300/10 p-4 text-sm text-cyan-50">
            <ShieldCheck className="mt-0.5 flex-shrink-0 text-cyan-300" size={20} />
            <p>Esta pantalla no aparece en el menú. Permite habilitar o inhabilitar el acceso general al sistema y guarda el estado en la base de datos persistente.</p>
          </div>

          <label className="mb-2 block text-sm font-bold text-slate-200">Clave secreta</label>
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              type="password"
              value={secret}
              onChange={e => setSecret(e.target.value)}
              className="min-h-12 flex-1 rounded-xl border border-white/10 bg-white px-4 text-slate-900 outline-none focus:border-cyan-300 focus:ring-4 focus:ring-cyan-300/20"
              placeholder="Ingresa la clave de control"
            />
            <button onClick={() => load()} disabled={loading || !secret.trim()} className="rounded-xl bg-cyan-500 px-5 py-3 font-extrabold text-white shadow-cyan transition hover:bg-cyan-600 disabled:opacity-60">
              {loading ? <Loader2 className="animate-spin" size={18} /> : 'Verificar'}
            </button>
          </div>

          {error && <div className="mt-5 flex gap-2 rounded-xl border border-red-400/30 bg-red-500/15 p-3 text-sm text-red-100"><AlertTriangle size={18} /> {error}</div>}
          {message && <div className="mt-5 flex gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/15 p-3 text-sm text-emerald-100"><CheckCircle2 size={18} /> {message}</div>}

          {status && (
            <div className="mt-8 grid gap-5 md:grid-cols-[1fr_auto] md:items-center">
              <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Estado actual</p>
                <div className="mt-3 flex items-center gap-3">
                  <span className={`h-3 w-3 rounded-full ${enabled ? 'bg-emerald-400' : 'bg-red-400'}`} />
                  <p className="text-2xl font-black">{enabled ? 'Sistema habilitado' : 'Sistema inhabilitado'}</p>
                </div>
                <p className="mt-2 text-sm text-slate-400">Última actualización: {status.updated_at || 'sin registro'}</p>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row md:flex-col">
                <button onClick={() => toggle(true)} disabled={saving || enabled} className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 font-extrabold text-white transition hover:bg-emerald-600 disabled:opacity-50">
                  <Power size={18} /> Habilitar
                </button>
                <button onClick={() => toggle(false)} disabled={saving || !enabled} className="inline-flex items-center justify-center gap-2 rounded-xl bg-red-500 px-5 py-3 font-extrabold text-white transition hover:bg-red-600 disabled:opacity-50">
                  <Power size={18} /> Inhabilitar
                </button>
              </div>
            </div>
          )}
        </div>

        <p className="mt-5 text-xs text-slate-500">Ruta: /lamb-control-2026 · Clave por defecto configurable con SECRET_SYSTEM_KEY en Docker.</p>
      </div>
    </div>
  )
}
