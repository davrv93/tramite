import axios from 'axios'

// En producción se sirve con Nginx y proxy same-origin: /api -> backend.
// En desarrollo local se puede sobreescribir con VITE_API_URL.
const BASE = import.meta.env.VITE_API_URL || '/api'

const api = axios.create({
  baseURL: BASE,
  headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
  timeout: 20000,
})

api.interceptors.request.use(cfg => {
  const t = localStorage.getItem('lamb_token')
  if (t) cfg.headers.Authorization = `Bearer ${t}`
  return cfg
})

api.interceptors.response.use(r => r, async err => {
  const original = err.config || {}
  const url = String(original.url || '')
  const canTryRefresh = !url.includes('/auth/refresh') && !url.includes('/auth/login') && !url.includes('/auth/provider-config') && !url.includes('/system/status')
  if (err.response?.status === 401 && canTryRefresh && !original._retry && localStorage.getItem('lamb_refresh_token')) {
    original._retry = true
    try {
      const { data } = await axios.post(`${BASE}/auth/refresh`, { refresh_token: localStorage.getItem('lamb_refresh_token') })
      localStorage.setItem('lamb_token', data.token)
      if (data.refresh_token) localStorage.setItem('lamb_refresh_token', data.refresh_token)
      original.headers = original.headers || {}
      original.headers.Authorization = `Bearer ${data.token}`
      return api(original)
    } catch (_) {}
  }
  if (err.response?.status === 401) {
    localStorage.removeItem('lamb_token')
    localStorage.removeItem('lamb_refresh_token')
    localStorage.removeItem('lamb_user')
    window.dispatchEvent(new Event('lamb-auth-expired'))
  }
  return Promise.reject(err)
})

export const authApi = {
  login: (username, password) => api.post('/auth/login', { username, password }),
  providerConfig: () => api.get('/auth/provider-config'),
  oauthLoginUrl: () => api.get('/auth/oauth2/login-url'),
  oauthCallback: (code, redirect_uri) => api.post('/auth/oauth2/callback', { code, redirect_uri }),
  externalToken: data => api.post('/auth/external-token', data),
  me: () => api.get('/auth/me'),
  refresh: refresh_token => api.post('/auth/refresh', { refresh_token }),
  logout: () => api.post('/auth/logout'),
  profile: data => api.put('/auth/profile', data),
  forgotPassword: email => api.post('/auth/forgot-password', { email }),
  resetPassword: (token, password) => api.post('/auth/reset-password', { token, password }),
}
export const dashboardApi = { get: id => api.get('/dashboard', { params: id ? { estudiante_id: id } : {} }) }
export const solicitudesApi = {
  list: params => api.get('/solicitudes', { params }),
  get: id => api.get(`/solicitudes/${id}`),
  create: data => api.post('/solicitudes', data),
  update: (id, data) => api.put(`/solicitudes/${id}`, data),
  updateEstado: (id, data) => api.put(`/solicitudes/${id}/estado`, data),
  avanzar: (id, data) => api.post(`/solicitudes/${id}/avanzar`, data),
  accionEtapa: (id, etapaId, data) => api.post(`/solicitudes/${id}/etapas/${etapaId}/accion`, data),
  validarRequisito: (id, requisitoId, data) => api.post(`/solicitudes/${id}/requisitos/${requisitoId}/validar`, data),
  documentosEmitidos: id => api.get(`/solicitudes/${id}/documentos-emitidos`),
  generarDocumentoFinal: (id, data) => api.post(`/solicitudes/${id}/documento-final/generar`, data),
  autoValidar: id => api.post(`/solicitudes/${id}/requisitos/auto-validar`),
  comentar: (id, contenido) => api.post(`/solicitudes/${id}/comentarios`, { contenido }),
  firmar: (id, data) => api.post(`/solicitudes/${id}/firmas/aplicar`, data),
  remove: id => api.delete(`/solicitudes/${id}`),
}
export const catalogoApi = {
  categorias: () => api.get('/categorias'),
  documentos: params => api.get('/documentos', { params }),
  crearCategoria: data => api.post('/categorias', data),
  editarCategoria: (id, data) => api.put(`/categorias/${id}`, data),
  eliminarCategoria: id => api.delete(`/categorias/${id}`),
  crearDocumento: data => api.post('/documentos', data),
  editarDocumento: (id, data) => api.put(`/documentos/${id}`, data),
  eliminarDocumento: id => api.delete(`/documentos/${id}`),
  crearRequisito: data => api.post('/requisitos', data),
  editarRequisito: (id, data) => api.put(`/requisitos/${id}`, data),
  eliminarRequisito: id => api.delete(`/requisitos/${id}`),
  crearRuta: data => api.post('/rutas', data),
  editarRuta: (id, data) => api.put(`/rutas/${id}`, data),
  eliminarRuta: id => api.delete(`/rutas/${id}`),
  crearEtapa: (rutaId, data) => api.post(`/rutas/${rutaId}/etapas`, data),
  editarEtapa: (rutaId, etapaId, data) => api.put(`/rutas/${rutaId}/etapas/${etapaId}`, data),
  eliminarEtapa: (rutaId, etapaId) => api.delete(`/rutas/${rutaId}/etapas/${etapaId}`),
  archivos: params => api.get('/catalogo/archivos', { params }),
  subirArchivo: data => api.post('/catalogo/archivos', data),
  eliminarArchivo: id => api.delete(`/catalogo/archivos/${id}`),
  descargarArchivo: id => api.get(`/catalogo/archivos/${id}/download`, { responseType:'blob' }),
  archivoUrl: id => `${BASE}/catalogo/archivos/${id}/download`,
  tokenArchivo: id => api.post(`/catalogo/archivos/${id}/token`),
}
export const plantillasApi = { list: params => api.get('/plantillas', { params }), variables: () => api.get('/plantillas/variables'), get: id => api.get(`/plantillas/${id}`), create: data => api.post('/plantillas', data), update: (id, data) => api.put(`/plantillas/${id}`, data), copy: id => api.post(`/plantillas/${id}/copiar`), download: id => api.get(`/plantillas/${id}/download`, { responseType:'blob' }), token: id => api.post(`/plantillas/${id}/token`), remove: id => api.delete(`/plantillas/${id}`) }
export const estudiantesApi = { buscar: q => api.get('/estudiantes/buscar', { params: { q } }), me: () => api.get('/estudiantes/me'), cursosMe: (refresh=false) => api.get('/estudiantes/me/cursos', { params: refresh ? { refresh: '1' } : {} }), cursos: id => api.get(`/estudiantes/${id}/cursos`), list: params => api.get('/estudiantes', { params }), get: id => api.get(`/estudiantes/${id}`) }
export const pagosApi = { list: params => api.get('/pagos', { params }), comprobante: (id, data) => api.post(`/pagos/${id}/comprobante`, data), validar: (id, data) => api.put(`/pagos/${id}/validar`, data), observar: (id, data) => api.put(`/pagos/${id}/observar`, data), rechazar: (id, data) => api.put(`/pagos/${id}/rechazar`, data) }
export const notificacionesApi = { list: uid => api.get('/notificaciones', { params: uid ? { usuario_id: uid } : {} }), marcarLeida: id => api.put(`/notificaciones/${id}/leer`), marcarTodas: uid => api.put('/notificaciones/leer-todas', null, { params: uid ? { usuario_id: uid } : {} }) }
export const institucionesApi = { list: () => api.get('/instituciones'), create: data => api.post('/instituciones', data), update: (id, data) => api.put(`/instituciones/${id}`, data), remove: id => api.delete(`/instituciones/${id}`) }
export const usuariosApi = { list: () => api.get('/usuarios'), roles: () => api.get('/roles'), programas: () => api.get('/programas'), create: data => api.post('/usuarios', data), update: (id, data) => api.put(`/usuarios/${id}`, data), password: (id, password) => api.put(`/usuarios/${id}/password`, { password }), remove: id => api.delete(`/usuarios/${id}`) }

export default api

export const uploadsApi = { create: data => api.post('/uploads', data), descargar: id => api.get(`/adjuntos/${id}/download`, { responseType:'blob' }), token: id => api.post(`/adjuntos/${id}/token`), downloadUrl: id => `${BASE}/adjuntos/${id}/download` }
export const firmasApi = { list: () => api.get('/firmas/config'), create: data => api.post('/firmas/config', data), update: (id,data) => api.put(`/firmas/config/${id}`, data), remove: id => api.delete(`/firmas/config/${id}`), imageUrl: (id, kind='firma') => `${BASE}/firmas/config/${id}/${kind}-imagen` }
export const auditoriaApi = { list: params => api.get('/auditoria', { params }) }
export const sistemaApi = {
  status: () => api.get('/system/status'),
  secretStatus: secret => api.get('/secret/system/status', { params: { secret } }),
  secretToggle: data => api.post('/secret/system/toggle', data),
  config: () => api.get('/sistema/config'),
  updateConfig: (clave, valor) => api.put(`/sistema/config/${clave}`, { valor }),
}
export const chatApi = {
  status: () => api.get('/chat/status'),
  history: conversationId => api.get('/chat/history', { params: conversationId ? { conversation_id: conversationId } : {} }),
  send: (message, conversationId) => api.post('/chat/message', { message, conversation_id: conversationId }),
}

export const documentosEmitidosApi = { descargar: id => api.get(`/documentos-emitidos/${id}/download`, { responseType:'blob' }), token: id => api.post(`/documentos-emitidos/${id}/token`), validar: codigo => api.get(`/validar-documento/${codigo}`) }


export const reportesApi = {
  solicitudesExcel: params => api.get('/reportes/solicitudes.xls', { params, responseType:'blob' }),
  pagosExcel: params => api.get('/reportes/pagos.xls', { params, responseType:'blob' }),
  auditoriaExcel: params => api.get('/reportes/auditoria.xls', { params, responseType:'blob' }),
  tramitesPdf: params => api.get('/reportes/tramites.pdf', { params, responseType:'blob' }),
}

export const academicSyncApi = {
  config: () => api.get('/academic-sync/config'),
  updateConfig: data => api.put('/academic-sync/config', data),
  test: data => api.post('/academic-sync/test', data),
  syncMe: () => api.post('/academic-sync/me'),
  syncStudent: id => api.post(`/academic-sync/estudiantes/${id}`),
  runs: () => api.get('/academic-sync/runs'),
  jobs: () => api.get('/oracle-sync/jobs'),
  dispatchJob: id => api.post(`/oracle-sync/jobs/${id}/dispatch`),
}
