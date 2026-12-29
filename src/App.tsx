import { useEffect, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { AuthProvider, useAuth } from './context/AuthContext'
import { AppProvider } from './context/AppContext'
import { CallProvider } from './context/CallContext'
import { ThemeProvider } from './context/ThemeContext'
import { Toasts } from './components/common/Toasts'
import { CallOverlay } from './components/call/CallOverlay'
import { AppLogo } from './components/common/AppLogo'
import { LoginPage } from './pages/LoginPage'
import { OnboardingPage } from './pages/OnboardingPage'
import { SuspendedPage } from './pages/SuspendedPage'
import { Workspace } from './components/layout/Workspace'
import { DirectChatPage } from './pages/DirectChatPage'
import { StarredPage } from './pages/StarredPage'
import { SettingsPage } from './pages/SettingsPage'
import { AdminPage } from './pages/AdminPage'

function FullScreenLoader() {
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-6 bg-app">
      <AppLogo size="lg" />
      <Loader2 className="h-6 w-6 animate-spin text-violet-400" />
    </div>
  )
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { session, profile, loading } = useAuth()
  if (loading) return <FullScreenLoader />
  if (!session) return <Navigate to="/login" replace />
  if (profile?.is_banned) return <Navigate to="/suspended" replace />
  if (profile && !profile.display_name?.trim()) return <Navigate to="/onboarding" replace />
  return <>{children}</>
}

function LoginRoute() {
  const { session, profile, loading } = useAuth()
  if (loading) return <FullScreenLoader />
  if (session) {
    if (profile?.is_banned) return <Navigate to="/suspended" replace />
    if (profile && !profile.display_name?.trim()) return <Navigate to="/onboarding" replace />
    return <Navigate to="/" replace />
  }
  return <LoginPage />
}

function OnboardingRoute() {
  const { session, profile, loading } = useAuth()
  if (loading) return <FullScreenLoader />
  if (!session) return <Navigate to="/login" replace />
  if (profile?.is_banned) return <Navigate to="/suspended" replace />
  if (profile?.display_name?.trim()) return <Navigate to="/" replace />
  return <OnboardingPage />
}

function AdminRoute() {
  const { isAdmin } = useAuth()
  if (!isAdmin) return <Navigate to="/" replace />
  return <AdminPage />
}

function ScrollReset() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

function AppRoutes() {
  const { session } = useAuth()
  return (
    <>
      <ScrollReset />
      <Routes>
        <Route path="/login" element={<LoginRoute />} />
        <Route path="/onboarding" element={<OnboardingRoute />} />
        <Route path="/suspended" element={<SuspendedPage />} />
        <Route path="/" element={<RequireAuth><Workspace /></RequireAuth>} />
        <Route path="/chat/:identifier" element={<RequireAuth><DirectChatPage /></RequireAuth>} />
        <Route path="/starred" element={<RequireAuth><StarredPage /></RequireAuth>} />
        <Route path="/settings" element={<RequireAuth><SettingsPage /></RequireAuth>} />
        <Route path="/admin" element={<RequireAuth><AdminRoute /></RequireAuth>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {session && (
        <>
          <Toasts />
          <CallOverlay />
        </>
      )}
    </>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppProvider>
          <CallProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </CallProvider>
        </AppProvider>
      </AuthProvider>
    </ThemeProvider>
  )
}
