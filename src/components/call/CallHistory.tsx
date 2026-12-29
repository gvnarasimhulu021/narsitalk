import { useEffect, useState } from 'react'
import { PhoneIncoming, PhoneMissed, PhoneOutgoing, Phone, Video } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type { CallRecord } from '../../lib/types'
import { cn, formatDuration, formatListTime } from '../../lib/utils'
import { useAuth } from '../../context/AuthContext'
import { useCall } from '../../context/CallContext'
import { Avatar } from '../common/Avatar'

const ACTIVE_STATUSES = new Set(['calling', 'ringing', 'ongoing'])

export function CallHistory() {
  const { profile } = useAuth()
  const { openCallById, startCall, markMissedCallsSeen, unseenMissedCount, activeCallId } = useCall()
  const [logs, setLogs] = useState<CallRecord[]>([])
  const [loading, setLoading] = useState(true)

  // Clear the red missed-call badge automatically when the Calls tab is opened
  useEffect(() => {
    markMissedCallsSeen()
  }, [unseenMissedCount, markMissedCallsSeen])

  useEffect(() => {
    const me = profile?.id
    if (!me) return
    let cancelled = false

    const load = async () => {
      const { data } = await supabase
        .from('calls')
        .select(
          '*, caller:profiles!calls_caller_id_fkey(*), receiver:profiles!calls_receiver_id_fkey(*)',
        )
        .or(`caller_id.eq.${me},receiver_id.eq.${me}`)
        .order('started_at', { ascending: false })
        .limit(100)
      if (!cancelled) {
        setLogs((data as unknown as CallRecord[]) || [])
        setLoading(false)
      }
    }
    void load()

    const channel = supabase
      .channel(`call-history:${me}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calls' }, () => {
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
        const peer = outgoing ? log.receiver : log.caller
        const peerName = peer?.display_name || peer?.email?.split('@')[0] || 'NarsiTalk user'
        const isActive = ACTIVE_STATUSES.has(log.status)
        const isMissed = log.status === 'missed'
        const isRejected = log.status === 'rejected'
        const receiverMissed = isMissed && !outgoing
        const activeLabel =
          log.status === 'ongoing'
            ? 'Ongoing'
            : log.status === 'calling'
              ? 'Calling...'
              : 'Ringing...'
        const statusLabel =
          log.status === 'ended'
            ? 'Ended'
            : isRejected
              ? 'Rejected'
              : isMissed
                ? 'Missed'
                : activeLabel
        const duration =
          log.status === 'ended' && log.ended_at
            ? Math.max(
                0,
                Math.floor(
                  (new Date(log.ended_at).getTime() -
                    new Date(log.answered_at || log.started_at).getTime()) /
                    1000,
                ),
              )
            : 0

        return (
          <div
            key={log.id}
            onClick={() => {
              if (isActive) void openCallById(log.id)
            }}
            className={cn(
              'flex items-center gap-3 px-3.5 py-2.5 transition',
              isActive ? 'cursor-pointer hover-theme' : 'hover-theme',
              activeCallId === log.id && 'bg-violet-500/15',
              isMissed && 'bg-rose-500/[0.04]',
            )}
            title={isActive ? 'Open this call' : undefined}
          >
            <Avatar size="md" profile={peer} />
            <div className="min-w-0 flex-1">
              <p className={cn('truncate text-sm font-semibold', isMissed ? 'text-rose-400' : 'text-main')}>
                {receiverMissed
                  ? `You have a missed ${log.call_type} call from ${peerName}`
                  : peerName}
              </p>
              <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted">
                {outgoing ? (
                  <PhoneOutgoing className={cn('h-3 w-3', isActive ? 'text-green-500' : 'text-violet-400')} />
                ) : isMissed ? (
                  <PhoneMissed className="h-3 w-3 text-rose-400" />
                ) : (
                  <PhoneIncoming className={cn('h-3 w-3', isActive ? 'text-green-500' : 'text-emerald-400')} />
                )}
                {isActive && (
                  <span className="relative ml-0.5 flex h-2.5 w-2.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-500 opacity-75" />
                    <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-green-500" />
                  </span>
                )}
                <span
                  className={cn(
                    isActive
                      ? 'font-semibold text-green-500'
                      : isMissed || isRejected
                        ? 'font-semibold text-rose-400'
                        : '',
                  )}
                >
                  {outgoing && isMissed ? 'Not answered' : statusLabel}
                </span>
                <span>·</span>
                <span>{formatListTime(log.started_at)}</span>
                {log.call_type === 'video' && (
                  <>
                    <span>·</span>
                    <span>Video</span>
                  </>
                )}
                {duration > 0 && (
                  <>
                    <span>·</span>
                    <span>{formatDuration(duration)}</span>
                  </>
                )}
              </p>
            </div>
            {peer && (
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  if (isActive) {
                    void openCallById(log.id)
                  } else {
                    void startCall(peer.id, log.call_type === 'video' ? 'video' : 'audio', log.conversation_id)
                  }
                }}
                className="rounded-full p-2.5 text-violet-400 transition hover-theme"
                title={isActive ? 'Open call' : 'Call back'}
                aria-label={isActive ? 'Open call' : 'Call back'}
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
