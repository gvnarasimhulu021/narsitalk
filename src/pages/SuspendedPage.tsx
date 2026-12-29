import { Ban, LogOut } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { AppLogo } from '../components/common/AppLogo'

export function SuspendedPage() {
  const { profile, signOut } = useAuth()
  return (
    <div className="flex min-h-full items-center justify-center bg-app px-5 py-10">
      <div className="surface w-full max-w-md rounded-3xl border p-8 text-center shadow-panel">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-400">
          <Ban className="h-8 w-8" />
        </div>
        <AppLogo size="sm" />
        <h1 className="mt-5 text-2xl font-bold text-main">Account Suspended</h1>
        <p className="mt-2 text-sm text-muted">
          Your NarsiTalk account has been suspended by an administrator and you cannot access chats.
        </p>
        {profile?.banned_reason && (
          <div className="mt-5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-left">
            <p className="text-xs font-semibold uppercase tracking-wider text-rose-400">Reason</p>
            <p className="mt-1 text-sm text-main">{profile.banned_reason}</p>
          </div>
        )}
        <button
          onClick={() => void signOut()}
          className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-purple py-3.5 text-sm font-semibold text-white transition hover:brightness-110"
        >
          <LogOut className="h-4 w-4" /> Sign out
        </button>
      </div>
    </div>
  )
}
