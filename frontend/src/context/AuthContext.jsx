import { createContext, useContext, useEffect, useMemo, useState, useCallback } from 'react'
import { authApi } from '../services/api'

const Ctx = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [estudiante, setEstudiante] = useState(null)
  const [loading, setLoading] = useState(true)

  const persist = payload => {
    localStorage.setItem('lamb_user', JSON.stringify({ user: payload.user, estudiante: payload.estudiante }))
    setUser(payload.user)
    setEstudiante(payload.estudiante || null)
  }

  const clear = () => {
    localStorage.removeItem('lamb_token')
    localStorage.removeItem('lamb_refresh_token')
    localStorage.removeItem('lamb_user')
    setUser(null)
    setEstudiante(null)
  }

  useEffect(() => {
    let mounted = true
    const boot = async () => {
      const token = localStorage.getItem('lamb_token')
      const cached = localStorage.getItem('lamb_user')
      if (cached) {
        try {
          const parsed = JSON.parse(cached)
          if (mounted) { setUser(parsed.user); setEstudiante(parsed.estudiante || null) }
        } catch (_) {}
      }
      if (!token) { localStorage.removeItem('lamb_refresh_token'); if (mounted) setLoading(false); return }
      try {
        const { data } = await authApi.me()
        if (mounted) persist(data)
      } catch (_) {
        clear()
      } finally {
        if (mounted) setLoading(false)
      }
    }
    boot()
    const onExpired = () => clear()
    window.addEventListener('lamb-auth-expired', onExpired)
    return () => { mounted = false; window.removeEventListener('lamb-auth-expired', onExpired) }
  }, [])

  const persistAuthPayload = data => {
    localStorage.setItem('lamb_token', data.token)
    if (data.refresh_token) localStorage.setItem('lamb_refresh_token', data.refresh_token)
    persist(data)
    return data
  }

  const login = useCallback(async (username, password) => {
    const { data } = await authApi.login(username, password)
    return persistAuthPayload(data)
  }, [])

  const oauthCallback = useCallback(async (code, redirectUri) => {
    const { data } = await authApi.oauthCallback(code, redirectUri)
    return persistAuthPayload(data)
  }, [])

  const logout = useCallback(async () => { try { await authApi.logout() } catch (_) {} clear() }, [])

  const staffRoles = ['admin','secretaria','secretaria_general','director_escuela','finanzas','registro_academico','consejo_facultad','consejo_universitario','rectorado']
  const value = useMemo(() => ({ user, estudiante, loading, login, oauthCallback, logout, isStaff: staffRoles.includes(user?.rol), canManageUsers: ['admin','secretaria_general'].includes(user?.rol), canManagePayments: ['admin','finanzas'].includes(user?.rol) }), [user, estudiante, loading, login, oauthCallback, logout])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useAuth = () => useContext(Ctx)
