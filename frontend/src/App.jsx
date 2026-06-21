import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import LoginPage from './pages/LoginPage'
import DashboardPage from './pages/DashboardPage'
import MisSolicitudesPage from './pages/MisSolicitudesPage'
import NuevaSolicitudPage from './pages/NuevaSolicitudPage'
import PagosPage from './pages/PagosPage'
import DetalleSolicitudPage from './pages/DetalleSolicitudPage'
import BandejaEntradaPage from './pages/BandejaEntradaPage'
import CatalogoPage from './pages/CatalogoPage'
import PlantillasPage from './pages/PlantillasPage'
import InstitucionesPage from './pages/InstitucionesPage'
import UsuariosPage from './pages/UsuariosPage'
import ConfiguracionPage from './pages/ConfiguracionPage'
import AuditoriaPage from './pages/AuditoriaPage'
import PerfilPage from './pages/PerfilPage'
import AyudaPage from './pages/AyudaPage'
import SecretSystemPage from './pages/SecretSystemPage'
import OAuthCallbackPage from './pages/OAuthCallbackPage'
import AdminLayout from './components/AdminLayout'
import StudentLayout from './components/StudentLayout'
import ChatbotWidget from './components/ChatbotWidget'

function ProtectedRoute({ children, roles }) {
  const { user, loading } = useAuth()
  if (loading) return <div className="flex items-center justify-center h-screen"><div className="animate-spin rounded-full h-10 w-10 border-b-2 border-cyan-500" /></div>
  if (!user) return <Navigate to="/login" replace />
  if (roles && !roles.includes(user.rol)) return <Navigate to="/dashboard" replace />
  return children
}

function AppRoutes() {
  const { user } = useAuth()
  return (
    <Routes>
      <Route path="/lamb-control-2026" element={<SecretSystemPage />} />
      <Route path="/login" element={user ? <Navigate to="/dashboard" replace /> : <LoginPage />} />
      <Route path="/oauth2/callback" element={<OAuthCallbackPage />} />
      <Route path="/callback" element={<OAuthCallbackPage />} />
      
      {/* Student routes */}
      <Route path="/" element={<ProtectedRoute><StudentLayout /></ProtectedRoute>}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="mis-solicitudes" element={<MisSolicitudesPage />} />
        <Route path="nueva-solicitud" element={<NuevaSolicitudPage />} />
        <Route path="pagos" element={<PagosPage />} />
        <Route path="solicitudes/:id" element={<DetalleSolicitudPage />} />
        <Route path="perfil" element={<PerfilPage />} />
        <Route path="configuracion" element={<PerfilPage />} />
        <Route path="ayuda" element={<AyudaPage />} />
      </Route>

      {/* Admin routes */}
      <Route path="/admin" element={<ProtectedRoute roles={['admin','secretaria','secretaria_general','director_escuela','finanzas','registro_academico','consejo_facultad','consejo_universitario','rectorado']}><AdminLayout /></ProtectedRoute>}>
        <Route index element={<Navigate to="/admin/bandeja" replace />} />
        <Route path="bandeja" element={<BandejaEntradaPage />} />
        <Route path="solicitudes/:id" element={<DetalleSolicitudPage isAdmin />} />
        <Route path="catalogo" element={<CatalogoPage />} />
        <Route path="plantillas" element={<PlantillasPage />} />
        <Route path="instituciones" element={<InstitucionesPage />} />
        <Route path="usuarios" element={<UsuariosPage />} />
        <Route path="configuracion" element={<ConfiguracionPage />} />
        <Route path="auditoria" element={<AuditoriaPage />} />
      </Route>

      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppRoutes />
        <ChatbotWidget />
      </BrowserRouter>
    </AuthProvider>
  )
}
