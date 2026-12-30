import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Bell,
  BellOff,
  BellRing,
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  Mic,
  Moon,
  Phone,
  Plus,
  Search,
  Shield,
  Star,
  StickyNote,
  Sun,
  UserPlus,
  Video as VideoIcon,
  X,
} from 'lucide-react'
import type { Profile } from '../../lib/types'
import { supabase } from '../../lib/supabase'
import { useApp } from '../../context/AppContext'
import { useAuth } from '../../context/AuthContext'
import { useTheme } from '../../context/ThemeContext'
import { cn, displayName, formatListTime, isPersonalNote } from '../../lib/utils'
import { Avatar } from '../common/Avatar'
import { PinModal } from '../common/PinModal'
import { ProfileModal } from '../common/ProfileModal'
import { CallHistory } from '../call/CallHistory'
import { useCall } from '../../context/CallContext'
import {
  getCurrentNotificationPermission,
  requestNotificationPermission,
} from '../../lib/notifications'

interface ChatListProps {
  activeId: string | null
  onSelect: (id: string) => void
  onGoStarred: () => void
  onGoAdmin: () => void
}

export function ChatList({ activeId, onSelect, onGoStarred, onGoAdmin }: ChatListProps) {
  const {
    summaries,
    lockedFolderUnlocked,
    verifyChatPin,
    unlockLockedFolder,
    relockLockedFolder,
    startOrOpenDirectChat,
    startChatWithProfile,
    openPersonalNote,
    searchContacts,
    refreshChats,
    notify,
  } = useApp()
  const { profile, isAdmin } = useAuth()
  const { theme, toggleTheme } = useTheme()
  const { unseenMissedCount } = useCall()

  const [tab, setTab] = useState<'all' | 'unread'>('all')
  const [bottomTab, setBottomTab] = useState<'chats' | 'calls'>('chats')
  const [profileOpen, setProfileOpen] = useState(false)
  const [newChatOpen, setNewChatOpen] = useState(false)
  const [directInput, setDirectInput] = useState('')
  const [contacts, setContacts] = useState<Profile[]>([])
  const [searching, setSearching] = useState(false)
  const [inlineError, setInlineError] = useState('')
  const [starting, setStarting] = useState(false)
  const [pinOpen, setPinOpen] = useState(false)
  const [folderExpanded, setFolderExpanded] = useState(false)
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => getCurrentNotificationPermission())
  const inlineSearchRef = useRef<HTMLInputElement | null>(null)
  const newChatOpenRef = useRef(false)
  newChatOpenRef.current = newChatOpen

  const closeNewChat = useCallback(() => {
    newChatOpenRef.current = false
    setNewChatOpen(false)
    setDirectInput('')
    setContacts([])
    setInlineError('')
    if (window.history.state?.narsitalkSearchOpen) {
      window.history.back()
    }
  }, [])

  const toggleNewChat = () => {
    if (newChatOpen) {
      closeNewChat()
      return
    }
    setBottomTab('chats')
    setNewChatOpen(true)
    window.history.pushState({ narsitalkSearchOpen: true }, '')
  }

  useEffect(() => {
    const handlePopState = () => {
      if (newChatOpenRef.current) closeNewChat()
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [closeNewChat])

  useEffect(() => {
    if (!newChatOpen) return
    const frame = window.requestAnimationFrame(() => inlineSearchRef.current?.focus())
    return () => window.cancelAnimationFrame(frame)
  }, [newChatOpen])

  useEffect(() => {
    if (!newChatOpen) return
    const q = directInput.trim()
    if (!q) {
      setContacts([])
      setInlineError('')
      setSearching(false)
      return
    }
    setSearching(true)
    let cancelled = false
    const timer = window.setTimeout(() => {
      void searchContacts(q)
        .then((list) => {
          if (!cancelled) {
            setContacts(list)
            setSearching(false)
          }
        })
        .catch(() => {
          if (!cancelled) setSearching(false)
        })
    }, 250)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [directInput, newChatOpen, searchContacts])

  // Live chat list updates: new conversations, membership changes, latest previews
  useEffect(() => {
    if (!profile?.id) return
    let timer: number | null = null
    const schedule = () => {
      if (timer) window.clearTimeout(timer)
      timer = window.setTimeout(() => void refreshChats(), 180)
    }
    const channel = supabase
      .channel(`chat-list-sync:${profile.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, schedule)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'conversation_members',
          filter: `user_id=eq.${profile.id}`,
        },
        schedule,
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, schedule)
      .subscribe()

    return () => {
      if (timer) window.clearTimeout(timer)
      supabase.removeChannel(channel)
    }
  }, [profile?.id, refreshChats])

  const visible = useMemo(
    () => summaries.filter((s) => (tab === 'unread' ? s.unreadCount > 0 : true)),
    [summaries, tab],
  )

  const normalChats = visible.filter((s) => !s.member.is_locked)
  const lockedChats = visible.filter((s) => s.member.is_locked)
  const totalUnread = summaries.reduce((sum, s) => sum + s.unreadCount, 0)

  const handleDirectStart = async () => {
    const value = directInput.trim()
    if (!value || starting) return
    setStarting(true)
    setInlineError('')
    const id = await startOrOpenDirectChat(value)
    setStarting(false)
    if (id) {
      closeNewChat()
      onSelect(id)
    } else {
      setInlineError(`No NarsiTalk account found for "${value}"`)
    }
  }

  const handleSelectContact = async (target: Profile) => {
    if (starting) return
    setStarting(true)
    setInlineError('')
    const id = await startChatWithProfile(target)
    setStarting(false)
    if (id) {
      closeNewChat()
      onSelect(id)
    }
  }

  const handlePersonalNote = async () => {
    if (starting) return
    setStarting(true)
    const id = await openPersonalNote()
    setStarting(false)
    if (id) {
      closeNewChat()
      onSelect(id)
    }
  }

  const toggleFolder = () => {
    if (lockedFolderUnlocked) {
      setFolderExpanded((v) => !v)
      return
    }
    setPinOpen(true)
  }

  return (
    <aside className="surface relative flex h-full w-full flex-col border-r md:w-[30%] md:min-w-[320px] md:max-w-[420px]">
      {/* Top bar: user avatar button + NarsiTalk (no chat bubble logo) */}
      <div className="flex items-center justify-between px-3.5 pb-1 pt-2">
        <button
          onClick={() => setProfileOpen(true)}
          className="flex items-center gap-2.5 text-left"
          title="Your profile"
          aria-label="Open profile"
        >
          <Avatar size="sm" profile={profile} showOnline />
          <span className="text-lg font-bold tracking-tight text-gradient-purple">NarsiTalk</span>
        </button>
        <div className="flex items-center gap-0.5">
          <button
            onClick={async () => {
              if (notificationPermission === 'granted') {
                notify('Notifications are enabled', 'info')
                return
              }
              if (notificationPermission === 'denied') {
                notify('Notifications are blocked — enable them in your browser settings', 'info')
                return
              }
              const result = await requestNotificationPermission()
              setNotificationPermission(result)
              if (result === 'granted') notify('Notifications enabled', 'success')
              else if (result === 'denied') notify('Notification permission denied', 'error')
            }}
            className="rounded-full p-2 text-muted transition hover-theme hover:text-violet-400"
            title={
              notificationPermission === 'granted'
                ? 'Notifications enabled'
                : notificationPermission === 'denied'
                  ? 'Notifications blocked'
                  : 'Enable Notifications'
            }
            aria-label="Enable Notifications"
          >
            {notificationPermission === 'granted' ? (
              <BellRing className="h-4 w-4 text-violet-400" />
            ) : notificationPermission === 'denied' ? (
              <BellOff className="h-4 w-4" />
            ) : (
              <Bell className="h-4 w-4" />
            )}
          </button>
          <button
            onClick={toggleTheme}
            className="rounded-full p-2 text-muted transition hover-theme hover:text-violet-400"
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button
            onClick={onGoStarred}
            className="rounded-full p-2 text-muted transition hover-theme hover:text-violet-400"
            title="Starred messages"
            aria-label="Starred messages"
          >
            <Star className="h-4 w-4" />
          </button>
          {isAdmin && (
            <button
              onClick={onGoAdmin}
              className="rounded-full p-2 text-violet-400 transition hover-theme"
              title="Admin dashboard"
              aria-label="Admin dashboard"
            >
              <Shield className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {bottomTab === 'chats' ? (
        newChatOpen ? (
          <>
            {/* Inline new-chat search bar directly at the top of the Home Screen */}
            <div className="border-b border-theme px-3.5 pb-2 pt-1">
              <div className="flex items-center gap-2 rounded-xl border border-violet-500/60 surface-2 px-3 py-2 focus-within:border-violet-500 focus-within:ring-1 focus-within:ring-violet-500/40">
                <Search className="h-4 w-4 shrink-0 text-violet-400" />
                <input
                  ref={inlineSearchRef}
                  autoFocus
                  value={directInput}
                  onChange={(e) => setDirectInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleDirectStart()
                    if (e.key === 'Escape') closeNewChat()
                  }}
                  placeholder="Search exact email or mobile number..."
                  className="min-w-0 flex-1 bg-transparent text-sm text-main outline-none placeholder:text-muted"
                />
                {directInput && (
                  <button
                    onClick={() => setDirectInput('')}
                    className="text-muted hover:text-main"
                    aria-label="Clear search"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
                <button
                  onClick={closeNewChat}
                  className="flex shrink-0 items-center gap-0.5 rounded-lg px-1.5 py-0.5 text-xs font-medium text-muted transition hover:bg-violet-500/15 hover:text-violet-400"
                  title="Cancel"
                  aria-label="Cancel new chat search"
                >
                  <X className="h-4 w-4" />
                  <span>Cancel</span>
                </button>
              </div>
            </div>

            {/* Inline results: Personal Note + live exact email/mobile contact matches */}
            <div className="scrollbar-thin flex-1 overflow-y-auto px-3.5 py-2">
              <button
                onClick={() => void handlePersonalNote()}
                disabled={starting}
                className="flex w-full items-center gap-3 rounded-xl border border-violet-500/30 bg-violet-500/10 px-3 py-3 text-left transition hover:bg-violet-500/20 disabled:opacity-50"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-purple text-white">
                  <StickyNote className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-main">Personal Note (You)</span>
                  <span className="block text-[11px] text-muted">A private space just for yourself</span>
                </span>
              </button>

              <p className="mb-2 mt-4 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
                {directInput.trim() ? 'Matching contacts' : 'Find a contact'}
              </p>
              {searching ? (
                <div className="flex justify-center py-4">
                  <Loader2 className="h-5 w-5 animate-spin text-violet-400" />
                </div>
              ) : contacts.length ? (
                <div className="space-y-1">
                  {contacts.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => void handleSelectContact(p)}
                      disabled={starting}
                      className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition hover-theme disabled:opacity-50"
                    >
                      <Avatar size="sm" profile={p} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-main">
                          {displayName(p)}
                        </span>
                        <span className="block truncate text-[11px] text-muted">
                          {[p.email, p.phone].filter(Boolean).join(' · ') || 'NarsiTalk user'}
                        </span>
                      </span>
                      {p.id === profile?.id && (
                        <span className="rounded-full bg-violet-500/20 px-2 py-0.5 text-[10px] font-semibold text-violet-400">
                          You
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              ) : directInput.trim() ? (
                <div className="rounded-xl border border-theme surface-2 px-3 py-4 text-center">
                  <p className="text-xs text-muted">No matching contacts found.</p>
                  <button
                    onClick={() => void handleDirectStart()}
                    disabled={starting}
                    className="mt-2 text-xs font-semibold text-violet-400 hover:text-violet-300 disabled:opacity-50"
                  >
                    Start chat by exact email/mobile instead
                  </button>
                </div>
              ) : (
                <p className="rounded-xl border border-theme surface-2 px-3 py-4 text-center text-xs text-muted">
                  Type an exact email or mobile number to start a chat.
                </p>
              )}
              {inlineError && <p className="mt-2 px-1 text-xs text-rose-400">{inlineError}</p>}
            </div>
          </>
        ) : (
          <>
            {/* Tabs */}
            <div className="flex border-b border-theme px-3.5">
              {(['all', 'unread'] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={cn(
                    'relative px-4 py-2 text-xs font-semibold capitalize transition',
                    tab === t ? 'text-violet-400' : 'text-muted hover:text-main',
                  )}
                >
                  {t === 'all' ? 'All chats' : 'Unread'}
                  {t === 'unread' && totalUnread > 0 && (
                    <span className="ml-1.5 rounded-full bg-gradient-purple px-1.5 py-0.5 text-[10px] text-white">
                      {totalUnread}
                    </span>
                  )}
                  {tab === t && (
                    <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-gradient-purple" />
                  )}
                </button>
              ))}
            </div>

            {/* Chat rows */}
            <div className="scrollbar-thin flex-1 overflow-y-auto py-1.5">
              {lockedChats.length > 0 && tab === 'all' && (
                <div className="mb-1">
                  <button
                    onClick={toggleFolder}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover-theme"
                  >
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/20 text-violet-400">
                      <Lock className="h-5 w-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-main">Locked Chats</span>
                      <span className="block text-[11px] text-muted">
                        {lockedChats.length} chat{lockedChats.length === 1 ? '' : 's'} · PIN protected
                      </span>
                    </span>
                    {lockedFolderUnlocked ? (
                      <ChevronDown className="h-4 w-4 text-muted" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-muted" />
                    )}
                  </button>
                  {lockedFolderUnlocked && folderExpanded && (
                    <div className="border-l-2 border-violet-500/40 pl-1 animate-fade-in">
                      {lockedChats.map((s) => (
                        <ChatRow
                          key={s.conversation.id}
                          summary={s}
                          active={activeId === s.conversation.id}
                          onClick={() => onSelect(s.conversation.id)}
                        />
                      ))}
                      <button
                        onClick={() => {
                          relockLockedFolder()
                          setFolderExpanded(false)
                          notify('Locked Chats folder closed', 'info')
                        }}
                        className="ml-4 mt-1 flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium text-violet-400 hover-theme"
                      >
                        <Lock className="h-3 w-3" /> Lock folder
                      </button>
                    </div>
                  )}
                </div>
              )}

              {normalChats.length === 0 && !(lockedChats.length > 0 && tab === 'all') ? (
                <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                  <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-400">
                    <UserPlus className="h-7 w-7" />
                  </div>
                  <p className="text-sm font-semibold text-main">No chats yet</p>
                  <p className="mt-1 text-xs text-muted">
                    Use the + button to start a chat with a phone number or email.
                  </p>
                </div>
              ) : (
                normalChats.map((s) => (
                  <ChatRow
                    key={s.conversation.id}
                    summary={s}
                    active={activeId === s.conversation.id}
                    onClick={() => onSelect(s.conversation.id)}
                  />
                ))
              )}
            </div>
          </>
        )
      ) : (
        <div className="flex items-center gap-2 border-b border-theme px-4 py-3">
          <Phone className="h-4 w-4 text-violet-400" />
          <h2 className="text-sm font-semibold text-main">Call History</h2>
        </div>
      )}
      {bottomTab === 'calls' && <CallHistory />}

      {/* Bottom navigation: fixed on mobile, constrained to sidebar on desktop */}
      <nav
        className={cn(
          'fixed inset-x-0 bottom-0 z-40 flex h-16 border-t border-theme surface md:static md:inset-auto md:z-auto md:w-full md:min-w-0 md:max-w-none',
          activeId && 'hidden md:flex',
        )}
      >
        <button
          onClick={() => {
            setBottomTab('chats')
            closeNewChat()
          }}
          className={cn(
            'relative flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition',
            bottomTab === 'chats' ? 'text-violet-400' : 'text-muted hover:text-main',
          )}
        >
          <MessageCircle className="h-5 w-5" />
          <span>Chats</span>
          {bottomTab === 'chats' && (
            <span className="absolute inset-x-6 top-0 h-0.5 rounded-full bg-gradient-purple" />
          )}
        </button>
        <button
          onClick={() => setBottomTab('calls')}
          className={cn(
            'relative flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition',
            bottomTab === 'calls' ? 'text-violet-400' : 'text-muted hover:text-main',
          )}
        >
          <span className="relative">
            <Phone className="h-5 w-5" />
            {unseenMissedCount > 0 && (
              <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[9px] font-bold text-white">
                {unseenMissedCount > 99 ? '99+' : unseenMissedCount}
              </span>
            )}
          </span>
          <span>Calls</span>
          {bottomTab === 'calls' && (
            <span className="absolute inset-x-6 top-0 h-0.5 rounded-full bg-gradient-purple" />
          )}
        </button>
      </nav>

      {/* New chat FAB: above mobile bottom nav, or above sidebar bottom nav on desktop */}
      <button
        onClick={toggleNewChat}
        className={cn(
          'fixed bottom-20 right-6 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-[#7C3AED] text-white shadow-xl shadow-violet-950/50 transition hover:bg-[#8B5CF6] active:scale-95 md:absolute md:bottom-20 md:right-4 md:z-30',
          activeId && 'hidden md:flex',
        )}
        title="New chat"
        aria-label="New chat"
      >
        <Plus className="h-7 w-7" />
      </button>

      <ProfileModal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        onGoStarred={onGoStarred}
        onGoAdmin={onGoAdmin}
        isAdmin={isAdmin}
      />

      <PinModal
        open={pinOpen}
        mode="verify"
        onClose={() => setPinOpen(false)}
        onSubmit={async (pin) => {
          const ok = await verifyChatPin(pin)
          if (ok) {
            unlockLockedFolder()
            setFolderExpanded(true)
            setPinOpen(false)
          }
          return ok
        }}
      />
    </aside>
  )
}

function ChatRow({
  summary,
  active,
  onClick,
}: {
  summary: import('../../lib/types').ConversationSummary
  active: boolean
  onClick: () => void
}) {
  const { lastMessage, other, unreadCount, conversation, member } = summary
  const isNote = isPersonalNote(summary)
  const preview: ReactNode = !lastMessage ? (
    <span className="truncate">{isNote ? 'Only you can see this' : 'No messages yet'}</span>
  ) : lastMessage.is_deleted ? (
    <span className="truncate">This message was deleted</span>
  ) : lastMessage.is_view_once ? (
    <span className="flex min-w-0 items-center gap-1">
      <Lock className="h-3 w-3 shrink-0 text-violet-400" />
      <span className="truncate">
        {lastMessage.viewed_at ? 'Opened a view-once photo' : 'View-once photo'}
      </span>
    </span>
  ) : lastMessage.media_type === 'image' ? (
    <span className="flex min-w-0 items-center gap-1">
      <ImageIcon className="h-3 w-3 shrink-0 text-violet-400" />
      <span className="truncate">{lastMessage.body || 'Photo'}</span>
    </span>
  ) : lastMessage.media_type === 'video' ? (
    <span className="flex min-w-0 items-center gap-1">
      <VideoIcon className="h-3 w-3 shrink-0 text-violet-400" />
      <span className="truncate">Video</span>
    </span>
  ) : lastMessage.media_type === 'document' ? (
    <span className="flex min-w-0 items-center gap-1">
      <FileText className="h-3 w-3 shrink-0 text-violet-400" />
      <span className="truncate">{lastMessage.body || 'Document'}</span>
    </span>
  ) : lastMessage.media_type === 'audio' ? (
    <span className="flex min-w-0 items-center gap-1">
      <Mic className="h-3 w-3 shrink-0 text-violet-400" />
      <span className="truncate">Voice note</span>
    </span>
  ) : lastMessage.media_type === 'location' ? (
    <span className="flex min-w-0 items-center gap-1">
      <MapPin className="h-3 w-3 shrink-0 text-violet-400" />
      <span className="truncate">Live location</span>
    </span>
  ) : (
    <span className="truncate">
      {!isNote && lastMessage.sender_id === member.user_id
        ? `You: ${lastMessage.body}`
        : lastMessage.body}
    </span>
  )
  return (
    <button
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition',
        active ? 'bg-violet-500/15 border-l-2 border-violet-500' : 'border-l-2 border-transparent hover-theme',
      )}
    >
      {isNote ? (
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-purple text-white ring-2 ring-[var(--border)]">
          <StickyNote className="h-5 w-5" />
        </span>
      ) : (
        <Avatar size="md" profile={other} showOnline />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5 truncate text-sm font-semibold text-main">
            {isNote ? (
              <>
                <StickyNote className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                <span className="truncate">Personal Note</span>
              </>
            ) : (
              <span className="truncate">{displayName(other)}</span>
            )}
          </span>
          <span className="shrink-0 text-[10px] text-muted">
            {formatListTime(lastMessage?.created_at || conversation.updated_at)}
          </span>
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2">
          <span className={cn('flex min-w-0 items-center text-xs', unreadCount ? 'font-medium text-main' : 'text-muted')}>
            {preview}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            {conversation.disappear_after_seconds && (
              <Clock className="h-3 w-3 text-violet-400" />
            )}
            {member.is_locked && <Lock className="h-3 w-3 text-violet-400" />}
            {unreadCount > 0 && (
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-gradient-purple px-1.5 text-[10px] font-bold text-white">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </div>
        </div>
      </div>
    </button>
  )
}




