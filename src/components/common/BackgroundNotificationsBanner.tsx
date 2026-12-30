import { useState } from 'react'
import { Bell, Loader2, X } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import {
  getCurrentNotificationPermission,
  requestNotificationPermission,
} from '../../lib/notifications'
import { subscribeUserToPush } from '../../lib/push'

const DISMISS_KEY = 'narsitalk:bg-notif-banner-dismissed'

export function BackgroundNotificationsBanner() {
  const { session } = useAuth()
  const [permission, setPermission] = useState(getCurrentNotificationPermission())
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(DISMISS_KEY) === '1'
    } catch {
      return false
    }
  })
  const [busy, setBusy] = useState(false)

  if (!session || dismissed || permission !== 'default') return null

  const dismiss = () => {
    setDismissed(true)
    try {
      sessionStorage.setItem(DISMISS_KEY, '1')
    } catch {
      // ignore
    }
  }

  const enable = async () => {
    setBusy(true)
    await requestNotificationPermission()
    setPermission(getCurrentNotificationPermission())
    void subscribeUserToPush()
    setBusy(false)
  }

  return (
    <div className="fixed inset-x-3 top-2 z-[500] mx-auto flex max-w-md items-center gap-2.5 rounded-2xl border border-violet-500/40 bg-[#18181B]/95 px-3.5 py-2.5 text-white shadow-2xl backdrop-blur">
      <Bell className="h-4 w-4 shrink-0 text-violet-400" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold">Enable Background Notifications</p>
        <p className="truncate text-[11px] text-zinc-400">
          Alerts for new messages and incoming calls
        </p>
      </div>
      <button
        type="button"
        onClick={() => void enable()}
        disabled={busy}
        className="flex shrink-0 items-center gap-1 rounded-full bg-[#7C3AED] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#8B5CF6] disabled:opacity-60"
      >
        {busy && <Loader2 className="h-3 w-3 animate-spin" />}
        Enable
      </button>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss notification banner"
        className="rounded-full p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}
