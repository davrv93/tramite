import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2, AlertTriangle } from 'lucide-react'
import { useAuth } from '../context/AuthContext'

export default function OAuthCallbackPage() {
  const navigate = useNavigate()
  const { oauthCallback } = useAuth()
  const [error, setError] = useState('')

  useEffect(() => {
    const run = async () => {
      const params = new URLSearchParams(window.location.search)
      const code = params.get('code')
      const err = params.get('error')
      if (err) { setError(params.get('error_description') || err); return }
      if (!code) { setError('No se recibió el código de autenticación.'); return }
      try {
        const redirectUri = `${window.location.origin}${window.location.pathname}`
        const data = await oauthCallback(code, redirectUri)
        const rol = data?.user?.rol
        navigate(['admin','secretaria','secretaria_general','director_escuela','finanzas','registro_academico','consejo_facultad','consejo_universitario','rectorado'].includes(rol) ? '/admin/bandeja' : '/dashboard', { replace:true })
      } catch (e) {
        setError(e?.response?.data?.message || 'No se pudo completar la autenticación OAuth2.')
      }
    }
    run()
  }, [navigate, oauthCallback])

  return <div className="min-h-screen flex items-center justify-center bg-navy-950 text-white p-6">
    <div className="max-w-md w-full rounded-3xl bg-white/10 border border-white/15 p-8 text-center shadow-2xl">
      {!error ? <>
        <Loader2 className="mx-auto animate-spin" size={42}/>
        <h1 className="mt-5 text-2xl font-black">Validando acceso institucional</h1>
        <p className="mt-2 text-sm text-white/70">Estamos conectando tu cuenta UPeU con el Sistema de tramites Lamb.</p>
      </> : <>
        <AlertTriangle className="mx-auto text-amber-300" size={42}/>
        <h1 className="mt-5 text-2xl font-black">No se pudo iniciar sesión</h1>
        <p className="mt-2 text-sm text-white/80">{error}</p>
        <button onClick={()=>navigate('/login', { replace:true })} className="mt-6 rounded-xl bg-white px-5 py-3 font-black text-navy-900">Volver al login</button>
      </>}
    </div>
  </div>
}
