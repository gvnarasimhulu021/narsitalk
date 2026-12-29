import { useMemo, useRef, useState } from 'react'
import {
  Check,
  CheckCheck,
  Download,
  Edit3,
  EyeOff,
  FileText,
  Flag,
  Lock,
  MoreHorizontal,
  Pin,
  Reply,
  Star,
  Trash2,
} from 'lucide-react'
import type { Message, Profile, Reaction } from '../../lib/types'
import { QUICK_REACTIONS, cn, formatTime, parseGeo } from '../../lib/utils'
import { renderFormattedText } from '../../lib/formatText'
import { getMediaUrl } from '../../lib/storage'
import { AudioPlayer } from './AudioPlayer'
import { LocationMap } from './LocationMap'

interface MessageBubbleProps {
  message: Message
  isMine: boolean
  isRead: boolean
  isPinned: boolean
  isStarred: boolean
  replyTo?: Message | null
  reactions: Reaction[]
  myUserId: string
  otherProfile: Profile | null
  onReply: (message: Message) => void
  onEdit: (message: Message) => void
  onDelete: (message: Message) => void
  onReact: (messageId: string, emoji: string) => void
  onStar: (messageId: string) => void
  onPin: (messageId: string | null) => void
  onReport: (message: Message) => void
  onOpenViewOnce: (message: Message) => void
  onOpenImage: (url: string) => void
  onJumpTo: (messageId: string) => void
}

export function MessageBubble({
  message,
  isMine,
  isRead,
  isPinned,
  isStarred,
  replyTo,
  reactions,
  myUserId,
  otherProfile,
  onReply,
  onEdit,
  onDelete,
  onReact,
  onStar,
  onPin,
  onReport,
  onOpenViewOnce,
  onOpenImage,
  onJumpTo,
}: MessageBubbleProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const longPress = useRef<number | null>(null)
  const geo = message.media_type === 'location' ? parseGeo(message.body) : null
  const canEdit = isMine && !message.is_deleted && Date.now() - new Date(message.created_at).getTime() < 15 * 60 * 1000
  const imageUrl = message.media_type === 'image' && message.media_url ? getMediaUrl(message.media_url) : null
  const videoUrl = message.media_type === 'video' && message.media_url ? getMediaUrl(message.media_url) : null
  const documentUrl = message.media_type === 'document' && message.media_url ? getMediaUrl(message.media_url) : null
  const audioUrl = message.media_type === 'audio' && message.media_url ? getMediaUrl(message.media_url) : null

  const groupedReactions = useMemo(() => {
    const map = new Map<string, { emoji: string; count: number; mine: boolean }>()
    for (const r of reactions) {
      const entry = map.get(r.emoji) || { emoji: r.emoji, count: 0, mine: false }
      entry.count += 1
      if (r.user_id === myUserId) entry.mine = true
      map.set(r.emoji, entry)
    }
    return [...map.values()]
  }, [reactions, myUserId])

  const clearLongPress = () => {
    if (longPress.current) {
      window.clearTimeout(longPress.current)
      longPress.current = null
    }
  }

  const startLongPress = () => {
    clearLongPress()
    longPress.current = window.setTimeout(() => setMenuOpen(true), 480)
  }

  if (message.is_deleted) {
    return (
      <div className={cn('flex px-3 sm:px-6', isMine ? 'justify-end' : 'justify-start')}>
        <div className="my-1 max-w-[80%] rounded-2xl border border-dashed border-theme surface-2 px-4 py-2.5 text-xs italic text-muted animate-fade-in">
          This message was deleted
        </div>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'group relative flex px-2 sm:px-6',
        isMine ? 'justify-end' : 'justify-start',
      )}
      onTouchStart={startLongPress}
      onTouchEnd={clearLongPress}
      onTouchMove={clearLongPress}
      onContextMenu={(e) => {
        e.preventDefault()
        setMenuOpen(true)
      }}
    >
      {/* Action popover */}
      {menuOpen && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setMenuOpen(false)} />
          <div
            className={cn(
              'absolute top-1 z-30 flex flex-col gap-1 rounded-2xl border border-theme surface p-2 shadow-2xl animate-pop-in',
              isMine ? 'right-3 sm:right-6' : 'left-3 sm:left-6',
            )}
          >
            <div className="flex items-center justify-center gap-0.5 border-b border-theme pb-1.5">
              {QUICK_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  onClick={() => {
                    onReact(message.id, emoji)
                    setMenuOpen(false)
                  }}
                  className="rounded-full p-1.5 text-lg transition hover:bg-[var(--hover)] active:scale-110"
                >
                  {emoji}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1 pt-1">
              <ActionBtn title="Reply" onClick={() => { onReply(message); setMenuOpen(false) }}>
                <Reply className="h-4 w-4" />
              </ActionBtn>
              <ActionBtn title={isStarred ? 'Unstar' : 'Star'} onClick={() => { onStar(message.id); setMenuOpen(false) }}>
                <Star className={cn('h-4 w-4', isStarred && 'fill-amber-400 text-amber-400')} />
              </ActionBtn>
              <ActionBtn
                title={isPinned ? 'Unpin' : 'Pin in chat'}
                onClick={() => { onPin(isPinned ? null : message.id); setMenuOpen(false) }}
              >
                <Pin className={cn('h-4 w-4', isPinned && 'text-violet-400')} />
              </ActionBtn>
              {canEdit && (
                <ActionBtn title="Edit" onClick={() => { onEdit(message); setMenuOpen(false) }}>
                  <Edit3 className="h-4 w-4" />
                </ActionBtn>
              )}
              {isMine && (
                <ActionBtn title="Delete for everyone" onClick={() => { onDelete(message); setMenuOpen(false) }}>
                  <Trash2 className="h-4 w-4 text-rose-400" />
                </ActionBtn>
              )}
              {!isMine && (
                <ActionBtn title="Report" onClick={() => { onReport(message); setMenuOpen(false) }}>
                  <Flag className="h-4 w-4 text-rose-400" />
                </ActionBtn>
              )}
            </div>
          </div>
        </>
      )}

      <div
        className={cn(
          'relative my-1 max-w-[85%] rounded-2xl px-3 py-2 text-[14px] leading-relaxed shadow-bubble animate-fade-in sm:max-w-[68%]',
          isMine
            ? 'rounded-br-md bg-gradient-purple text-white'
            : 'rounded-bl-md border border-theme bubble-in text-main',
          isPinned && 'ring-1 ring-violet-400/50',
        )}
      >
        {/* Reply quote */}
        {replyTo && (
          <button
            onClick={() => onJumpTo(replyTo.id)}
            className={cn(
              'mb-1.5 block w-full rounded-lg border-l-[3px] px-2.5 py-1.5 text-left text-xs transition',
              isMine
                ? 'border-violet-200 bg-white/15 hover:bg-white/25'
                : 'border-violet-500 bg-violet-500/10 hover:bg-violet-500/20',
            )}
          >
            <div className={cn('font-semibold', isMine ? 'text-violet-100' : 'text-violet-400')}>
              {replyTo.sender_id === myUserId ? 'You' : otherProfile?.display_name || 'Contact'}
            </div>
            <div className="truncate opacity-80">
              {replyTo.is_deleted
                ? 'This message was deleted'
                : replyTo.media_type === 'image'
                  ? '📷 Photo'
                  : replyTo.media_type === 'video'
                    ? '🎬 Video'
                    : replyTo.media_type === 'document'
                      ? `📄 ${replyTo.body || 'Document'}`
                      : replyTo.media_type === 'audio'
                        ? '🎤 Voice note'
                        : replyTo.media_type === 'location'
                          ? '📍 Location'
                          : replyTo.body}
            </div>
          </button>
        )}

        {/* Media content */}
        {message.is_view_once ? (
          <button
            type="button"
            disabled={isMine || Boolean(message.viewed_at) || !message.media_url}
            onClick={() => onOpenViewOnce(message)}
            className={cn(
              'flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition',
              isMine ? 'border-white/25 bg-white/10 hover:bg-white/20' : 'border-theme surface-2 hover-theme',
              message.viewed_at ? 'opacity-70' : '',
            )}
          >
            <span
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-full',
                isMine ? 'bg-white/20 text-white' : 'bg-violet-500/15 text-violet-400',
              )}
            >
              {message.viewed_at ? <EyeOff className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
            </span>
            <span>
              <span className="block text-sm font-semibold">
                {message.viewed_at ? 'Opened' : 'Photo'}
              </span>
              <span className={cn('block text-[11px]', isMine ? 'text-violet-100/80' : 'text-muted')}>
                {message.viewed_at
                  ? 'View once · no longer available'
                  : isMine
                    ? 'View once · recipient can open once'
                    : 'Tap to view once'}
              </span>
            </span>
          </button>
        ) : imageUrl ? (
          <button
            type="button"
            onClick={() => onOpenImage(imageUrl)}
            className="mb-1.5 block w-full overflow-hidden rounded-xl"
          >
            <img
              src={imageUrl}
              alt="Shared image"
              loading="lazy"
              className="max-h-72 w-full rounded-xl object-cover transition hover:brightness-95"
            />
            {message.is_hd && (
              <span className="absolute left-3 top-3 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white">
                HD
              </span>
            )}
          </button>
        ) : videoUrl ? (
          <div className="mb-1.5 overflow-hidden rounded-xl">
            <video
              src={videoUrl}
              controls
              playsInline
              className="max-h-72 w-full rounded-xl bg-black object-cover"
            />
          </div>
        ) : documentUrl ? (
          <a
            href={documentUrl}
            target="_blank"
            rel="noopener noreferrer"
            download
            className={cn(
              'mb-1.5 flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition',
              isMine ? 'border-white/25 bg-white/10 hover:bg-white/20' : 'border-theme surface-2 hover-theme',
            )}
          >
            <span
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-full',
                isMine ? 'bg-white/20' : 'bg-violet-500/15 text-violet-400',
              )}
            >
              <FileText className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">
                {message.body || 'Document'}
              </span>
              <span className={cn('block text-[11px]', isMine ? 'text-violet-100/80' : 'text-muted')}>
                Tap to open
              </span>
            </span>
            <Download className="h-4 w-4 shrink-0 opacity-80" />
          </a>
        ) : audioUrl ? (
          <div className="mb-1">
            <AudioPlayer src={audioUrl} isMine={isMine} />
          </div>
        ) : geo ? (
          <div className="mb-1.5">
            <LocationMap point={geo} />
          </div>
        ) : null}

        {/* Text body */}
        {!geo && !documentUrl && message.body && (
          <p className="whitespace-pre-wrap break-words">{renderFormattedText(message.body)}</p>
        )}

        {/* Meta row */}
        <div
          className={cn(
            'mt-1 flex items-center justify-end gap-1 text-[10px]',
            isMine ? 'text-violet-100/75' : 'text-muted',
          )}
        >
          {isStarred && <Star className="h-3 w-3 fill-amber-400 text-amber-400" />}
          {isPinned && <Pin className="h-3 w-3 text-violet-400" />}
          {message.edited_at && <span>Edited</span>}
          <span>{formatTime(message.created_at)}</span>
          {isMine &&
            (isRead ? (
              <CheckCheck className="h-3.5 w-3.5 text-[#C4B5FD]" aria-label="Read" />
            ) : Date.now() - new Date(message.created_at).getTime() > 1200 ? (
              <CheckCheck className="h-3.5 w-3.5 opacity-70" aria-label="Delivered" />
            ) : (
              <Check className="h-3.5 w-3.5 opacity-70" aria-label="Sent" />
            ))}
        </div>
      </div>

      {/* Reactions below bubble */}
      {groupedReactions.length > 0 && (
        <div className={cn('absolute -bottom-3 z-10 flex gap-1', isMine ? 'right-5' : 'left-5')}>
          {groupedReactions.map((r) => (
            <button
              key={r.emoji}
              onClick={() => onReact(message.id, r.emoji)}
              className={cn(
                'flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] shadow-sm transition',
                r.mine
                  ? 'border-violet-400 bg-violet-500/25 text-main'
                  : 'border-theme surface text-main',
              )}
            >
              <span>{r.emoji}</span>
              {r.count > 1 && <span className="font-semibold">{r.count}</span>}
            </button>
          ))}
        </div>
      )}

      {/* Desktop quick actions on hover */}
      {!menuOpen && (
        <button
          onClick={() => setMenuOpen(true)}
          aria-label="Message actions"
          className={cn(
            'absolute top-1/2 hidden -translate-y-1/2 rounded-full border border-theme surface p-1.5 text-muted opacity-0 shadow-md transition group-hover:opacity-100 sm:block',
            isMine ? 'left-1' : 'right-1',
          )}
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      )}
    </div>
  )
}

function ActionBtn({
  title,
  onClick,
  children,
}: {
  title: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="rounded-lg p-2 text-muted transition hover-theme hover:text-main"
    >
      {children}
    </button>
  )
}
