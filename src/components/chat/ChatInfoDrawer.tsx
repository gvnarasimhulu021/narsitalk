import { useState } from 'react'
import {
  Ban,
  Clock,
  Copy,
  Flag,
  KeyRound,
  Link2,
  Lock,
  Phone,
  ShieldCheck,
  Star,
  StickyNote,
  Video,
  X,
} from 'lucide-react'
import type { ConversationSummary, Message } from '../../lib/types'
import { DISAPPEAR_OPTIONS, cn, displayName, formatLastSeen, formatListTime, isPersonalNote } from '../../lib/utils'
import { getMediaUrl } from '../../lib/storage'
import { useApp } from '../../context/AppContext'
import { useAuth } from '../../context/AuthContext'
import { Avatar } from '../common/Avatar'
import { PinModal } from '../common/PinModal'
import { ReportModal } from '../common/ReportModal'

interface ChatInfoDrawerProps {
  summary: ConversationSummary
  messages: Message[]
  onClose: () => void
  onStartCall: (type: 'audio' | 'video') => void
  onOpenStars: () => void
  onOpenImage: (url: string) => void
}

export function ChatInfoDrawer({
  summary,
  messages,
  onClose,
  onStartCall,
  onOpenStars,
  onOpenImage,
}: ChatInfoDrawerProps) {
  const {
    blockedIds,
    blockUser,
    unblockUser,
    setDisappearTimer,
    setChatLocked,
    setChatPin,
    notify,
  } = useApp()
  const { profile } = useAuth()
  const [pinModal, setPinModal] = useState(false)
  const [reportModal, setReportModal] = useState(false)
  const other = summary.other
  const isNote = isPersonalNote(summary)
  const isBlocked = other ? blockedIds.includes(other.id) : false
  const sharedImages = messages.filter(
    (m) => m.media_type === 'image' && m.media_url && !m.is_view_once && !m.is_deleted,
  )
  const directLink = `${window.location.origin}/chat/${encodeURIComponent(
    other?.phone || other?.email || '',
  )}`

  return (
    <aside className="surface absolute inset-y-0 right-0 z-30 flex w-full max-w-sm flex-col border-l shadow-2xl animate-fade-in">
      <div className="flex items-center justify-between border-b border-theme px-4 py-3">
        <h3 className="text-sm font-semibold text-main">Chat info</h3>
        <button onClick={onClose} className="rounded-full p-1.5 text-muted hover-theme" aria-label="Close">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="scrollbar-thin flex-1 overflow-y-auto">
        <div className="flex flex-col items-center px-5 py-7 text-center">
          {isNote ? (
            <span className="flex h-28 w-28 items-center justify-center rounded-full bg-gradient-purple text-white ring-2 ring-[var(--border)]">
              <StickyNote className="h-12 w-12" />
            </span>
          ) : (
            <Avatar size="xl" profile={other} showOnline />
          )}
          <h2 className="mt-3 text-xl font-bold text-main">
            {isNote ? 'Personal Note' : displayName(other)}
          </h2>
          <p className="mt-1 text-xs text-violet-400">
            {isNote
              ? 'Only you can see this chat'
              : formatLastSeen(other?.last_seen, Boolean(other?.is_online))}
          </p>
          {!isNote && other?.about && <p className="mt-2 text-sm text-muted">“{other.about}”</p>}
          {!isNote && (
            <div className="mt-5 flex gap-2">
              <button
                onClick={() => onStartCall('audio')}
                className="flex items-center gap-2 rounded-xl bg-gradient-purple px-4 py-2 text-xs font-semibold text-white"
              >
                <Phone className="h-4 w-4" /> Voice
              </button>
              <button
                onClick={() => onStartCall('video')}
                className="flex items-center gap-2 rounded-xl border border-theme surface-2 px-4 py-2 text-xs font-semibold text-violet-400 hover-theme"
              >
                <Video className="h-4 w-4" /> Video
              </button>
            </div>
          )}
        </div>

        <div className="space-y-4 border-t border-theme px-4 py-5 text-sm">
          {!isNote && (
            <div>
              <p className="mb-1 text-[11px] uppercase tracking-wider text-muted">Contact</p>
              <p className="text-main">{other?.email || '—'}</p>
              {other?.phone && <p className="text-muted">{other.phone}</p>}
            </div>
          )}

          {!isNote && (
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(directLink)
                  notify('Direct chat link copied', 'success')
                } catch {
                  notify('Could not copy link', 'error')
                }
              }}
              className="flex w-full items-center gap-3 rounded-xl border border-theme surface-2 px-3 py-2.5 text-left transition hover-theme"
            >
              <Link2 className="h-4 w-4 text-violet-400" />
              <span className="flex-1 text-main">Copy direct chat link</span>
              <Copy className="h-3.5 w-3.5 text-muted" />
            </button>
          )}

          <button
            onClick={onOpenStars}
            className="flex w-full items-center gap-3 rounded-xl border border-theme surface-2 px-3 py-2.5 text-left transition hover-theme"
          >
            <Star className="h-4 w-4 text-amber-400" />
            <span className="flex-1 text-main">Starred messages</span>
          </button>
        </div>

        {/* Disappearing messages */}
        <div className="border-t border-theme px-4 py-5">
          <div className="mb-2.5 flex items-center gap-2">
            <Clock className="h-4 w-4 text-violet-400" />
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">
              Disappearing messages
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {DISAPPEAR_OPTIONS.map((opt) => (
              <button
                key={opt.label}
                onClick={() => void setDisappearTimer(opt.value)}
                className={cn(
                  'rounded-xl border px-3 py-2 text-xs font-medium transition',
                  summary.conversation.disappear_after_seconds === opt.value
                    ? 'border-violet-500 bg-violet-500/20 text-violet-300'
                    : 'border-theme surface-2 text-muted hover-theme',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-muted">
            New messages auto-delete after the selected time.
          </p>
        </div>

        {/* Privacy controls */}
        <div className="space-y-2 border-t border-theme px-4 py-5">
          <p className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted">
            <ShieldCheck className="h-4 w-4 text-violet-400" /> Privacy
          </p>
          <button
            onClick={() => void setChatLocked(summary.conversation.id, !summary.member.is_locked)}
            className="flex w-full items-center gap-3 rounded-xl border border-theme surface-2 px-3 py-2.5 text-left transition hover-theme"
          >
            <Lock className="h-4 w-4 text-violet-400" />
            <span className="flex-1 text-sm text-main">
              {summary.member.is_locked ? 'Remove from Locked Chats' : 'Move to Locked Chats'}
            </span>
          </button>
          <button
            onClick={() => setPinModal(true)}
            className="flex w-full items-center gap-3 rounded-xl border border-theme surface-2 px-3 py-2.5 text-left transition hover-theme"
          >
            <KeyRound className="h-4 w-4 text-violet-400" />
            <span className="flex-1 text-sm text-main">
              {profile?.chat_lock_pin_hash ? 'Change Chat Lock PIN' : 'Set 4-digit Chat Lock PIN'}
            </span>
          </button>
          {other && (
            <>
              <button
                onClick={() => (isBlocked ? void unblockUser(other.id) : void blockUser(other.id))}
                className="flex w-full items-center gap-3 rounded-xl border border-theme surface-2 px-3 py-2.5 text-left transition hover-theme"
              >
                <Ban className={cn('h-4 w-4', isBlocked ? 'text-emerald-400' : 'text-rose-400')} />
                <span className="flex-1 text-sm text-main">
                  {isBlocked ? 'Unblock user' : 'Block user'}
                </span>
              </button>
              <button
                onClick={() => setReportModal(true)}
                className="flex w-full items-center gap-3 rounded-xl border border-theme surface-2 px-3 py-2.5 text-left transition hover-theme"
              >
                <Flag className="h-4 w-4 text-rose-400" />
                <span className="flex-1 text-sm text-main">Report user</span>
              </button>
            </>
          )}
        </div>

        {/* Shared media */}
        <div className="border-t border-theme px-4 py-5">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted">
            Shared photos ({sharedImages.length})
          </p>
          {sharedImages.length ? (
            <div className="grid grid-cols-3 gap-1.5">
              {sharedImages.map((m) => {
                const url = getMediaUrl(m.media_url)
                return url ? (
                  <button
                    key={m.id}
                    onClick={() => onOpenImage(url)}
                    className="aspect-square overflow-hidden rounded-lg border border-theme"
                  >
                    <img src={url} alt="Shared media" className="h-full w-full object-cover" />
                  </button>
                ) : null
              })}
            </div>
          ) : (
            <p className="text-xs text-muted">No photos shared yet</p>
          )}
        </div>
      </div>

      <PinModal
        open={pinModal}
        mode={profile?.chat_lock_pin_hash ? 'change' : 'set'}
        onClose={() => setPinModal(false)}
        onSubmit={async (pin) => {
          await setChatPin(pin)
          return true
        }}
      />
      {other && (
        <ReportModal
          open={reportModal}
          onClose={() => setReportModal(false)}
          reportedUserId={other.id}
          reportedName={displayName(other)}
        />
      )}
      <p className="border-t border-theme px-4 py-2 text-center text-[10px] text-muted">
        Chat created {formatListTime(summary.conversation.created_at)}
      </p>
    </aside>
  )
}
