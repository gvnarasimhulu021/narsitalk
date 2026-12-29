import { useEffect, useState } from 'react'
import { PhoneIncoming, PhoneMissed, PhoneOutgoing, Phone, Video } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type { CallType, Profile } from '../../lib/types'
import { cn, formatDuration, formatListTime } from '../../lib/utils'
import { useAuth } from '../../context/AuthContext'
import { useCall } from '../../context/CallContext'
import { Avatar } from '../common/Avatar'

interface CallLogRow {
  id: string
  caller_id: string
  callee_id: string
  call_type: CallType
  status: 'completed' | 'missed' | 'declined' | 'busy' | 'no_answer'
  duration_seconds: number
  created_at: string
  caller?: Profile | null
  callee?: Profile | null
}

export function CallHistory() {
  const { profile } = useAuth()
  const { startCall } = useCall()
  const [logs, setLogs] = useState<CallLogRow[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const me = profile?.id
    if (!me) return
    let cancelled = false

    const load = async () => {
      const { data } = await supabase
        .from('call_logs')
        .select(
          '*, caller:profiles!call_logs_caller_id_fkey(*), callee:profiles!call_logs_callee_id_fkey(*)',
        )
        .or(`caller_id.eq.${me},callee_id.eq.${me}`)
        .order('created_at', { ascending: false })
        .limit(100)
      if (!cancelled) {
        setLogs((data as unknown as CallLogRow[]) || [])
        setLoading(false)
      }
    }
    void load()

    const channel = supabase
      .channel(`call-history:${me}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'call_logs' }, () => {
        void load()
      })
      .subscribe()

    return () => {
      cancelled = true
      supabase.removeChannel(channel)
    }
  }, [profile?.id])

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <span className="text-xs text-muted">Loading calls…</span>
      </div>
    )
  }

  if (!logs.length) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-400">
          <Phone className="h-7 w-7" />
        </div>
        <p className="text-sm font-semibold text-main">No calls yet</p>
        <p className="mt-1 text-xs text-muted">Your voice and video call history appears here.</p>
      </div>
    )
  }

  return (
    <div className="scrollbar-thin flex-1 overflow-y-auto py-1.5">
      {logs.map((log) => {
        const outgoing = log.caller_id === profile?.id
        const peer = outgoing ? log.callee : log.caller
        const missed = log.status === 'missed' || log.status === 'no_answer' || log.status === 'declined' || log.status === 'busy'
        const label =
          log.status === 'declined'
            ? 'Declined'
            : log.status === 'busy'
              ? 'Busy'
              : log.status === 'no_answer'
                ? 'No answer'
                : log.status === 'missed'
                  ? 'Missed'
                  : outgoing
                    ? 'Outgoing'
                    : 'Incoming'
        return (
          <div key={log.id} className="flex items-center gap-3 px-3.5 py-2.5 hover-theme">
            <Avatar size="md" profile={peer} />
            <div className="min-w-0 flex-1">
              <p className={cn('truncate text-sm font-semibold', missed ? 'text-rose-400' : 'text-main')}>
                {peer?.display_name || peer?.email?.split('@')[0] || 'NarsiTalk user'}
              </p>
              <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted">
                {outgoing ? (
                  <PhoneOutgoing className="h-3 w-3 text-violet-400" />
                ) : missed ? (
                  <PhoneMissed className="h-3 w-3 text-rose-400" />
                ) : (
                  <PhoneIncoming className="h-3 w-3 text-emerald-400" />
                )}
                <span>{label}</span>
                <span>·</span>
                <span>{formatListTime(log.created_at)}</span>
                {log.status === 'completed' && log.duration_seconds > 0 && (
                  <>
                    <span>·</span>
                    <span>{formatDuration(log.duration_seconds)}</span>
                  </>
                )}
              </p>
            </div>
            {peer && (
              <button
                onClick={() => void startCall(peer.id, log.call_type)}
                className="rounded-full p-2.5 text-violet-400 transition hover-theme"
                title={`Call back (${log.call_type})`}
                aria-label="Call back"
              >
                {log.call_type === 'video' ? <Video className="h-5 w-5" /> : <Phone className="h-5 w-5" />}
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
