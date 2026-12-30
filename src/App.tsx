import { useEffect, useState, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { AuthProvider, useAuth } from './context/AuthContext'
import { AppProvider } from './context/AppContext'
import { ToneProvider } from './context/ToneContext'
import { CALL_ID_CHANGE_EVENT, CallProvider, useCall } from './context/CallContext'
import { unlockAudio } from './lib/callAudio'
import { supabase } from './lib/supabase'
import { ThemeProvider } from './context/ThemeContext'
import { CallOverlay } from './components/call/CallOverlay'
import { Toasts } from './components/common/Toasts'
import { AppLogo } from './components/common/AppLogo'
import { BackgroundNotificationsBanner } from './components/common/BackgroundNotificationsBanner'
import { LoginPage } from './pages/LoginPage'
import { OnboardingPage } from './pages/OnboardingPage'
import { SuspendedPage } from './pages/SuspendedPage'
import { Workspace } from './components/layout/Workspace'
import { DirectChatPage } from './pages/DirectChatPage'
import { StarredPage } from './pages/StarredPage'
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
  const { session, loading } = useAuth()
  const [checking, setChecking] = useState(true)
  const [allowed, setAllowed] = useState(false)
  const userId = session?.user.id || null

  useEffect(() => {
    let active = true
    if (!userId) {
      setAllowed(false)
      setChecking(false)
      return
    }
    setChecking(true)
    void supabase
      .from('profiles')
      .select('is_admin')
      .eq('id', userId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return
        setAllowed(!error && data?.is_admin === true)
        setChecking(false)
      })
    return () => {
      active = false
    }
  }, [userId])

  if (loading || checking) return <FullScreenLoader />
  if (!session || !allowed) return <Navigate to="/" replace />
  return <AdminPage />
}

function ScrollReset() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

/** Watches ?call_id=... from the URL on load and change, opening that call in the global overlay. */
function CallUrlSync() {
  const { activeCallId, openCallById } = useCall()
  useEffect(() => {
    const check = () => {
      const callId = new URLSearchParams(window.location.search).get('call_id')
      if (callId && activeCallId !== callId) void openCallById(callId)
    }
    check()
    window.addEventListener('popstate', check)
    window.addEventListener(CALL_ID_CHANGE_EVENT, check)
    return () => {
      window.removeEventListener('popstate', check)
      window.removeEventListener(CALL_ID_CHANGE_EVENT, check)
    }
  }, [activeCallId, openCallById])
  return null
}

function AppRoutes() {
  return (
    <>
      <ScrollReset />
      <CallUrlSync />
      <Routes>
        <Route path="/login" element={<LoginRoute />} />
        <Route path="/onboarding" element={<OnboardingRoute />} />
        <Route path="/suspended" element={<SuspendedPage />} />
        <Route path="/" element={<RequireAuth><Workspace /></RequireAuth>} />
        <Route path="/chat/:identifier" element={<RequireAuth><DirectChatPage /></RequireAuth>} />
        <Route path="/starred" element={<RequireAuth><StarredPage /></RequireAuth>} />
        <Route path="/admin" element={<RequireAuth><AdminRoute /></RequireAuth>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  )
}

export default function App() {
  useEffect(() => {
    // Unlock the shared AudioContext on the first tap/click anywhere in the app
    // so incoming call ringtones play reliably on mobile Chrome and desktop browsers.
    const onFirstGesture = () => {
      unlockAudio()
    }
    window.addEventListener('pointerdown', onFirstGesture, { once: true })
    window.addEventListener('keydown', onFirstGesture, { once: true })
    return () => {
      window.removeEventListener('pointerdown', onFirstGesture)
      window.removeEventListener('keydown', onFirstGesture)
    }
  }, [])

  return (
    <ThemeProvider>
      <AuthProvider>
        <ToneProvider>
          <AppProvider>
            {/* CallProvider subscribes globally to call:${currentUser.id} as soon as login completes */}
            <CallProvider>
              <BrowserRouter>
                <AppRoutes />
              </BrowserRouter>
              <Toasts />
              <BackgroundNotificationsBanner />
              {/* Single global call overlay mounted at app root, outside all chat routes */}
              <CallOverlay />
            </CallProvider>
          </AppProvider>
        </ToneProvider>
      </AuthProvider>
    </ThemeProvider>
  )
}
