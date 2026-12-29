import { useMemo, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Lock,
  LogOut,
  Moon,
  Plus,
  Search,
  Settings,
  Shield,
  Star,
  Sun,
  UserPlus,
  X,
} from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { useAuth } from '../../context/AuthContext'
import { useTheme } from '../../context/ThemeContext'
import { cn, displayName, formatLastSeen, formatListTime } from '../../lib/utils'
import { AppLogo } from '../common/AppLogo'
import { Avatar } from '../common/Avatar'
import { PinModal } from '../common/PinModal'

interface ChatListProps {
  activeId: string | null
  onSelect: (id: string) => void
  onGoSettings: () => void
  onGoStarred: () => void
  onGoAdmin: () => void
}

export function ChatList({
  activeId,
  onSelect,
  onGoSettings,
  onGoStarred,
  onGoAdmin,
}: ChatListProps) {
  const {
    summaries,
    lockedFolderUnlocked,
    verifyChatPin,
    unlockLockedFolder,
    relockLockedFolder,
    startOrOpenDirectChat,
    notify,
  } = useApp()
  const { profile, isAdmin, signOut } = useAuth()
  const { theme, toggleTheme } = useTheme()

  const [search, setSearch] = useState('')
  const [tab, setTab] = useState<'all' | 'unread'>('all')
  const [showNewChat, setShowNewChat] = useState(false)
  const [directInput, setDirectInput] = useState('')
  const [starting, setStarting] = useState(false)
  const [pinOpen, setPinOpen] = useState(false)
  const [folderExpanded, setFolderExpanded] = useState(false)

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return summaries.filter((s) => {
      if (tab === 'unread' && s.unreadCount === 0) return false
      if (!q) return true
      return (
        displayName(s.other).toLowerCase().includes(q) ||
        (s.other?.email || '').toLowerCase().includes(q) ||
        (s.other?.phone || '').toLowerCase().includes(q) ||
        (s.lastMessage?.body || '').toLowerCase().includes(q)
      )
    })
  }, [summaries, search, tab])

  const normalChats = visible.filter((s) => !s.member.is_locked)
  const lockedChats = visible.filter((s) => s.member.is_locked)
  const totalUnread = summaries.reduce((sum, s) => sum + s.unreadCount, 0)

  const handleDirectStart = async () => {
    const value = directInput.trim()
    if (!value || starting) return
    setStarting(true)
    const id = await startOrOpenDirectChat(value)
    setStarting(false)
    if (id) {
      setDirectInput('')
      setShowNewChat(false)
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
    <aside className="surface flex h-full w-full flex-col border-r md:w-[30%] md:min-w-[320px] md:max-w-[420px]">
      {/* Top bar */}
      <div className="flex items-center justify-between px-3.5 pb-2 pt-3.5">
        <AppLogo size="sm" />
        <div className="flex items-center gap-0.5">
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
          <button
            onClick={() => setShowNewChat((v) => !v)}
            className="rounded-full p-2 text-muted transition hover-theme hover:text-violet-400"
            title="New chat by phone or email"
            aria-label="New chat"
          >
            {showNewChat ? <X className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="px-3.5 pb-2">
        <div className="flex items-center gap-2 rounded-xl border border-theme surface-2 px-3 py-2">
          <Search className="h-4 w-4 shrink-0 text-muted" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search chats…"
            className="min-w-0 flex-1 bg-transparent text-sm text-main outline-none placeholder:text-muted"
          />
          {search && (
            <button onClick={() => setSearch('')} className="text-muted hover:text-main">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Direct chat link input */}
      {showNewChat && (
        <div className="mx-3.5 mb-2 rounded-xl border border-violet-500/30 bg-violet-500/[0.07] p-2.5 animate-fade-in">
          <p className="mb-1.5 text-[11px] font-semibold text-violet-400">
            Start a direct chat by phone or email
          </p>
          <div className="flex gap-1.5">
            <input
              autoFocus
              value={directInput}
              onChange={(e) => setDirectInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleDirectStart()
              }}
              placeholder="9876543210 or name@example.com"
              className="surface-2 min-w-0 flex-1 rounded-lg border border-theme px-2.5 py-2 text-xs text-main outline-none focus:border-violet-500"
            />
            <button
              onClick={() => void handleDirectStart()}
              disabled={starting || !directInput.trim()}
              className="flex items-center gap-1 rounded-lg bg-gradient-purple px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" /> Start
            </button>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex border-b border-theme px-3.5">
        {(['all', 'unread'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={cn(
              'relative px-4 py-2.5 text-xs font-semibold capitalize transition',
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
        {lockedChats.length > 0 && !search && tab === 'all' && (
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
                  <ChatRow key={s.conversation.id} summary={s} active={activeId === s.conversation.id} onClick={() => onSelect(s.conversation.id)} />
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

        {normalChats.length === 0 && !(lockedChats.length > 0 && !search && tab === 'all') ? (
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

      {/* Bottom profile bar */}
      <div className="flex items-center gap-2.5 border-t border-theme px-3.5 py-2.5">
        <Avatar size="sm" profile={profile} showOnline />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold text-main">{displayName(profile)}</p>
          <p className="truncate text-[10px] text-muted">{formatLastSeen(profile?.last_seen, Boolean(profile?.is_online))}</p>
        </div>
        <button
          onClick={onGoSettings}
          className="rounded-full p-2 text-muted transition hover-theme hover:text-violet-400"
          title="Settings"
          aria-label="Settings"
        >
          <Settings className="h-4 w-4" />
        </button>
        <button
          onClick={() => void signOut()}
          className="rounded-full p-2 text-muted transition hover-theme hover:text-rose-400"
          title="Log out"
          aria-label="Log out"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>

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
  const preview = lastMessage
    ? lastMessage.is_deleted
      ? 'This message was deleted'
      : lastMessage.is_view_once
        ? lastMessage.viewed_at
          ? 'Opened a view-once photo'
          : '🔒 Photo'
        : lastMessage.media_type === 'image'
          ? `📷 ${lastMessage.body || 'Photo'}`
          : lastMessage.media_type === 'audio'
            ? '🎤 Voice note'
            : lastMessage.media_type === 'location'
              ? '📍 Live location'
              : `${lastMessage.sender_id === member.user_id ? 'You: ' : ''}${lastMessage.body}`
    : 'No messages yet'

  return (
    <button
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition',
        active ? 'bg-violet-500/15 border-l-2 border-violet-500' : 'border-l-2 border-transparent hover-theme',
      )}
    >
      <Avatar size="md" profile={other} showOnline />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-sm font-semibold text-main">{displayName(other)}</span>
          <span className="shrink-0 text-[10px] text-muted">
            {formatListTime(lastMessage?.created_at || conversation.updated_at)}
          </span>
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2">
          <span className={cn('truncate text-xs', unreadCount ? 'font-medium text-main' : 'text-muted')}>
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
