import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Ban,
  FileText,
  Image as ImageIcon,
  Loader2,
  MapPin,
  MessageSquareDashed,
  Mic,
  Phone,
  PhoneMissed,
  Pin,
  Search,
  StickyNote,
  Video,
  X,
} from 'lucide-react'
import type { ConversationSummary, Message } from '../../lib/types'
import { supabase } from '../../lib/supabase'
import { displayName, formatLastSeen, isPersonalNote } from '../../lib/utils'
import { useApp } from '../../context/AppContext'
import { useCall } from '../../context/CallContext'
import { Avatar } from '../common/Avatar'
import { Modal } from '../common/Modal'
import { ReportModal } from '../common/ReportModal'
import { MessageBubble } from './MessageBubble'
import { MessageInput } from './MessageInput'
import { ChatInfoDrawer } from './ChatInfoDrawer'
import { ViewOnceModal } from './ViewOnceModal'

interface ChatWindowProps {
  summary: ConversationSummary
  onBack: () => void
  onOpenStars: () => void
  initialHighlight?: string
}

export function ChatWindow({ summary, onBack, onOpenStars, initialHighlight }: ChatWindowProps) {
  const {
    messages,
    reactions,
    profilesById,
    typingByConversation,
    starred,
    blockedIds,
    loadingMessages,
    toggleReaction,
    toggleStar,
    togglePin,
    deleteMessage,
    sendTyping,
    unblockUser,
    upsertRealtimeMessage,
  } = useApp()
  const { startCall } = useCall()
  const conv = summary.conversation
  const activeConversationId = conv.id
  const other = summary.other
  const isNote = isPersonalNote(summary)

  const [replyingTo, setReplyingTo] = useState<Message | null>(null)
  const [editing, setEditing] = useState<Message | null>(null)
  const [infoOpen, setInfoOpen] = useState(false)
  const [viewOnce, setViewOnce] = useState<Message | null>(null)
  const [lightbox, setLightbox] = useState<string | null>(null)
  const [reportTarget, setReportTarget] = useState<{ userId: string; messageId?: string } | null>(null)
  const [highlightId, setHighlightId] = useState<string | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchText, setSearchText] = useState('')

  const messagesContainerRef = useRef<HTMLDivElement | null>(null)

  const scrollToBottomInstant = () => {
    const el = messagesContainerRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }

  useEffect(() => {
    setReplyingTo(null)
    setEditing(null)
    setInfoOpen(false)
    setSearchOpen(false)
    setSearchText('')
  }, [conv.id])

  // Live real-time messages for the active conversation (INSERT + UPDATE, deduplicated by id)
  useEffect(() => {
    const convId = conv.id
    const channel = supabase
      .channel(`active-messages:${convId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `conversation_id=eq.${convId}`,
        },
        (payload) => {
          upsertRealtimeMessage(payload.new as Message, convId)
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
          filter: `conversation_id=eq.${convId}`,
        },
        (payload) => {
          upsertRealtimeMessage(payload.new as Message, convId)
        },
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [conv.id, upsertRealtimeMessage])

  const lastMessageKey = messages.length
    ? `${messages[messages.length - 1].id}:${messages[messages.length - 1].created_at}`
    : ''

  const prevConvId = useRef<string | null>(null)
  const prevLastKey = useRef<string>('')
  const pendingOpenRef = useRef<string | null>(null)
  const pinRafRef = useRef<number | null>(null)
  const pinTimersRef = useRef<number[]>([])

  const clearPinTimers = () => {
    if (pinRafRef.current !== null) {
      cancelAnimationFrame(pinRafRef.current)
      pinRafRef.current = null
    }
    pinTimersRef.current.forEach((id) => window.clearTimeout(id))
    pinTimersRef.current = []
  }

  useEffect(() => () => clearPinTimers(), [])

  useLayoutEffect(() => {
    const isNewChat = prevConvId.current !== activeConversationId
    if (isNewChat) {
      clearPinTimers()
      pendingOpenRef.current = activeConversationId
      prevConvId.current = activeConversationId
      prevLastKey.current = ''
    }

    if (loadingMessages) return

    if (initialHighlight && messages.some((m) => m.id === initialHighlight)) {
      clearPinTimers()
      pendingOpenRef.current = null
      window.setTimeout(() => jumpTo(initialHighlight), 250)
      prevLastKey.current = lastMessageKey
      return
    }

    if (isNewChat || pendingOpenRef.current === activeConversationId) {
      // Opening a chat: force an instant jump to the very bottom, and repeat
      // after layout / late image rendering / mobile keyboard resize.
      scrollToBottomInstant()
      if (pinTimersRef.current.length === 0) {
        pinRafRef.current = requestAnimationFrame(scrollToBottomInstant)
        pinTimersRef.current.push(
          window.setTimeout(scrollToBottomInstant, 100),
          window.setTimeout(() => {
            scrollToBottomInstant()
            pendingOpenRef.current = null
            pinRafRef.current = null
            pinTimersRef.current = []
          }, 300),
        )
      }
      prevLastKey.current = lastMessageKey
      return
    }

    const isNewMessage = prevLastKey.current !== lastMessageKey
    const el = messagesContainerRef.current
    const distanceFromBottom = el ? el.scrollHeight - el.scrollTop - el.clientHeight : 0
    if (isNewMessage && el && distanceFromBottom < 140) {
      // Brand-new message after the chat is already open: smooth scroll only.
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    }
    prevLastKey.current = lastMessageKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConversationId, messages.length, lastMessageKey, initialHighlight, loadingMessages])

  const typingUsers = useMemo(() => {
    const map = typingByConversation[conv.id] || {}
    return Object.keys(map)
      .filter((id) => id !== summary.member.user_id)
      .map((id) => displayName(profilesById[id]))
  }, [typingByConversation, conv.id, summary.member.user_id, profilesById])

  const pinnedMessage = useMemo(
    () => messages.find((m) => m.id === conv.pinned_message_id) || null,
    [messages, conv.pinned_message_id],
  )

  const starredIds = useMemo(() => new Set(starred.map((s) => s.message_id)), [starred])
  const messagesById = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages])
  const isBlocked = other ? blockedIds.includes(other.id) : false
  const filteredMessages = searchText.trim()
    ? messages.filter((m) => m.body.toLowerCase().includes(searchText.trim().toLowerCase()))
    : messages

  const jumpTo = (messageId: string) => {
    setHighlightId(messageId)
    document.getElementById(`msg-${messageId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    window.setTimeout(() => setHighlightId(null), 1800)
  }

  return (
    <section className="relative flex h-full min-w-0 flex-1 flex-col chat-wallpaper">
      {/* Header */}
      <header className="surface z-10 flex items-center gap-2 border-b px-2 py-2 sm:gap-3 sm:px-4 sm:py-2.5">
        <button
          onClick={onBack}
          className="rounded-full p-2 text-muted transition hover-theme hover:text-main md:hidden"
          aria-label="Back to chats"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <button
          onClick={() => setInfoOpen(true)}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
        >
          {isNote ? (
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-purple text-white ring-2 ring-[var(--border)]">
              <StickyNote className="h-5 w-5" />
            </span>
          ) : (
            <Avatar size="sm" profile={other} showOnline />
          )}
          <div className="min-w-0 flex-1">
            <h1 className="flex items-center gap-1.5 truncate text-sm font-semibold text-main sm:text-base">
              {isNote ? (
                <>
                  <StickyNote className="h-4 w-4 shrink-0 text-violet-400" />
                  <span className="truncate">Personal Note</span>
                </>
              ) : (
                <span className="truncate">{displayName(other)}</span>
              )}
            </h1>
            <p className="truncate text-[11px] text-violet-400">
              {isNote
                ? 'Only you can see this chat'
                : typingUsers.length
                  ? `${typingUsers.join(', ')} typing…`
                  : formatLastSeen(other?.last_seen, Boolean(other?.is_online))}
            </p>
          </div>
        </button>
        <div className="flex items-center gap-0.5 sm:gap-1">
          {!isNote && (
            <>
              {/* other.id is the receiver from conversation_members, used as call:${receiverId} */}
              <button
                onClick={() => void startCall(other?.id || '', 'audio', conv.id)}
                disabled={!other || isBlocked}
                className="rounded-full p-2 text-muted transition hover-theme hover:text-violet-400 disabled:opacity-40"
                title="Voice call"
                aria-label="Voice call"
              >
                <Phone className="h-5 w-5" />
              </button>
              <button
                onClick={() => void startCall(other?.id || '', 'video', conv.id)}
                disabled={!other || isBlocked}
                className="rounded-full p-2 text-muted transition hover-theme hover:text-violet-400 disabled:opacity-40"
                title="Video call"
                aria-label="Video call"
              >
                <Video className="h-5 w-5" />
              </button>
            </>
          )}
          <button
            onClick={() => {
              setSearchOpen((v) => !v)
              if (searchOpen) setSearchText('')
            }}
            className="rounded-full p-2 text-muted transition hover-theme hover:text-violet-400"
            title="Search in chat"
            aria-label="Search in chat"
          >
            <Search className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Search bar */}
      {searchOpen && (
        <div className="surface flex items-center gap-2 border-b px-3 py-2">
          <Search className="h-4 w-4 text-violet-400" />
          <input
            autoFocus
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search messages…"
            className="flex-1 bg-transparent text-sm text-main outline-none placeholder:text-muted"
          />
          {searchText && (
            <span className="text-[11px] text-muted">
              {filteredMessages.length} found
            </span>
          )}
          <button onClick={() => { setSearchOpen(false); setSearchText('') }} className="text-muted hover:text-main">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Pinned message banner */}
      {pinnedMessage && (
        <div className="surface flex items-center gap-3 border-b border-violet-500/25 bg-violet-500/[0.06] px-3 py-2 sm:px-4">
          <button
            onClick={() => jumpTo(pinnedMessage.id)}
            className="flex min-w-0 flex-1 items-center gap-3 text-left"
          >
            <Pin className="h-4 w-4 shrink-0 text-violet-400" />
            <span className="min-w-0 flex-1">
              <span className="block text-[11px] font-semibold text-violet-400">Pinned message</span>
              <span className="block truncate text-xs text-main">
                {pinnedMessage.is_deleted
                  ? 'This message was deleted'
                  : pinnedMessage.body ||
                    (pinnedMessage.media_type ? (
                      <span className="inline-flex items-center gap-1">
                        {pinnedMessage.media_type === 'document' ? (
                          <FileText className="h-3 w-3 shrink-0 text-violet-400" />
                        ) : pinnedMessage.media_type === 'location' ? (
                          <MapPin className="h-3 w-3 shrink-0 text-violet-400" />
                        ) : pinnedMessage.media_type === 'image' ? (
                          <ImageIcon className="h-3 w-3 shrink-0 text-violet-400" />
                        ) : pinnedMessage.media_type === 'audio' ? (
                          <Mic className="h-3 w-3 shrink-0 text-violet-400" />
                        ) : (
                          <Video className="h-3 w-3 shrink-0 text-violet-400" />
                        )}
                        {pinnedMessage.media_type}
                      </span>
                    ) : '')}
              </span>
            </span>
          </button>
          <button
            onClick={() => void togglePin(null)}
            className="rounded-full p-1 text-muted hover:text-main"
            aria-label="Unpin message"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Blocked notice */}
      {isBlocked && (
        <div className="flex items-center justify-between gap-3 border-b border-rose-500/25 bg-rose-500/10 px-4 py-2 text-xs text-rose-200">
          <span className="flex items-center gap-2">
            <Ban className="h-4 w-4" /> You blocked {displayName(other)}. Unblock to send messages.
          </span>
          {other && (
            <button onClick={() => void unblockUser(other.id)} className="font-semibold underline">
              Unblock
            </button>
          )}
        </div>
      )}

      {/* Messages */}
      <div
        ref={messagesContainerRef}
        className="scrollbar-thin [overflow-anchor:none] flex-1 overflow-y-auto py-3"
      >
        {loadingMessages ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-violet-400" />
          </div>
        ) : filteredMessages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-400">
              <MessageSquareDashed className="h-7 w-7" />
            </div>
            <p className="text-sm font-semibold text-main">
              {searchText ? 'No matching messages' : isNote ? 'Your Personal Note is empty' : 'No messages yet'}
            </p>
            <p className="mt-1 text-xs text-muted">
              {searchText
                ? 'Try another search term'
                : isNote
                  ? 'Save reminders, links, or thoughts here — only you can see them.'
                  : 'Say hello! Messages are end-to-end encrypted in transit.'}
            </p>
          </div>
        ) : (
          <div className="space-y-0.5 pb-4">
            {filteredMessages.map((m) => {
              const isMine = m.sender_id === summary.member.user_id
              const readAt = summary.otherLastReadAt
                ? new Date(summary.otherLastReadAt).getTime()
                : 0
              const isRead = isMine && (isNote || readAt >= new Date(m.created_at).getTime())
              if (m.system_type) {
                return (
                  <div key={m.id} id={`msg-${m.id}`} className="my-2 flex justify-center px-4">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/25 bg-rose-500/10 px-3 py-1 text-[11px] font-medium text-rose-400">
                      <PhoneMissed className="h-3 w-3" /> {m.body}
                    </span>
                  </div>
                )
              }
              return (
                <div
                  key={m.id}
                  id={`msg-${m.id}`}
                  className={highlightId === m.id ? 'rounded-2xl bg-violet-500/20 ring-1 ring-violet-400/60' : ''}
                >
                  <MessageBubble
                    message={m}
                    isMine={isMine}
                    isRead={isRead}
                    isPinned={conv.pinned_message_id === m.id}
                    isStarred={starredIds.has(m.id)}
                    replyTo={m.reply_to_id ? messagesById.get(m.reply_to_id) : null}
                    reactions={reactions.filter((r) => r.message_id === m.id)}
                    myUserId={summary.member.user_id}
                    otherProfile={other}
                    onReply={(msg) => setReplyingTo(msg)}
                    onEdit={(msg) => setEditing(msg)}
                    onDelete={(msg) => void deleteMessage(msg)}
                    onReact={(id, emoji) => void toggleReaction(id, emoji)}
                    onStar={(id) => void toggleStar(id)}
                    onPin={(id) => void togglePin(id)}
                    onReport={(msg) =>
                      other && setReportTarget({ userId: other.id, messageId: msg.id })
                    }
                    onOpenViewOnce={(msg) => setViewOnce(msg)}
                    onOpenImage={(url) => setLightbox(url)}
                    onJumpTo={jumpTo}
                  />
                </div>
              )
            })}
          </div>
        )}
        {typingUsers.length > 0 && (
          <div className="flex items-center gap-2 px-6 py-1 text-xs text-violet-400">
            <span className="flex gap-0.5">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-violet-400 [animation-delay:-0.3s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-violet-400 [animation-delay:-0.15s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-violet-400" />
            </span>
            <span>{typingUsers.join(', ')} typing…</span>
          </div>
        )}
      </div>

      {/* Composer */}
      <MessageInput
        conversationId={conv.id}
        replyingTo={replyingTo}
        editing={editing}
        onCancelReply={() => setReplyingTo(null)}
        onCancelEdit={() => setEditing(null)}
        onTyping={(isTyping) => sendTyping(conv.id, isTyping)}
      />

      {/* Drawers & modals */}
      {infoOpen && (
        <ChatInfoDrawer
          summary={summary}
          messages={messages}
          onClose={() => setInfoOpen(false)}
          onStartCall={(type) => void startCall(other?.id || '', type)}
          onOpenStars={() => {
            setInfoOpen(false)
            onOpenStars()
          }}
          onOpenImage={(url) => setLightbox(url)}
        />
      )}
      <ViewOnceModal message={viewOnce} onClose={() => setViewOnce(null)} />
      <Modal open={Boolean(lightbox)} onClose={() => setLightbox(null)} className="max-w-3xl">
        {lightbox && (
          <div className="flex items-center justify-center p-2">
            <img src={lightbox} alt="Full size" className="max-h-[80vh] w-full rounded-xl object-contain" />
          </div>
        )}
      </Modal>
      {reportTarget && other && (
        <ReportModal
          open
          onClose={() => setReportTarget(null)}
          reportedUserId={reportTarget.userId}
          reportedName={displayName(other)}
          messageId={reportTarget.messageId || null}
        />
      )}
    </section>
  )
}

