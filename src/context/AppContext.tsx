import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { supabase } from '../lib/supabase'
import { cacheLocalPinHash, getLocalPinHash, hashPin } from '../lib/crypto'
import { deleteMedia, downloadMedia, uploadMedia } from '../lib/storage'
import { getCurrentNotificationPermission, showMessageNotification } from '../lib/notifications'
import type {
  BlockedUser,
  Conversation,
  ConversationMember,
  ConversationSummary,
  Message,
  Profile,
  Reaction,
  Report,
  StarredMessage,
} from '../lib/types'
import { digitsOnly, isDuplicateKeyError, isExpired, isPersonalNote, normalizePhone } from '../lib/utils'
import { useAuth } from './AuthContext'
import { useTones } from './ToneContext'

export interface ToastItem {
  id: string
  message: string
  kind: 'info' | 'success' | 'error'
}

interface NewMessageInput {
  conversationId: string
  body?: string
  mediaPath?: string | null
  mediaType?: 'image' | 'video' | 'audio' | 'document' | 'location' | null
  fileSizeBytes?: number
  isHd?: boolean
  isViewOnce?: boolean
  replyToId?: string | null
}

interface AppValue {
  summaries: ConversationSummary[]
  activeId: string | null
  messages: Message[]
  reactions: Reaction[]
  starred: StarredMessage[]
  profilesById: Record<string, Profile>
  typingByConversation: Record<string, Record<string, number>>
  blockedIds: string[]
  lockedChatIds: Set<string>
  lockedFolderUnlocked: boolean
  loadingChats: boolean
  loadingMessages: boolean
  toasts: ToastItem[]
  notify: (message: string, kind?: ToastItem['kind']) => void
  dismissToast: (id: string) => void
  selectConversation: (id: string | null) => void
  upsertRealtimeMessage: (message: Message | null, conversationId: string, removed?: boolean) => void
  refreshChats: () => Promise<void>
  refreshStarred: () => Promise<void>
  sendMessage: (input: NewMessageInput) => Promise<Message | null>
  editMessage: (messageId: string, body: string) => Promise<void>
  deleteMessage: (message: Message) => Promise<void>
  openViewOnce: (message: Message) => Promise<string | null>
  toggleReaction: (messageId: string, emoji: string) => Promise<void>
  toggleStar: (messageId: string) => Promise<void>
  togglePin: (messageId: string | null) => Promise<void>
  setDisappearTimer: (seconds: number | null) => Promise<void>
  markRead: (conversationId: string) => Promise<void>
  sendTyping: (conversationId: string, isTyping: boolean) => void
  setChatLocked: (conversationId: string, locked: boolean) => Promise<void>
  setChatPin: (pin: string) => Promise<void>
  verifyChatPin: (pin: string) => Promise<boolean>
  unlockLockedFolder: () => void
  relockLockedFolder: () => void
  blockUser: (userId: string) => Promise<void>
  unblockUser: (userId: string) => Promise<void>
  reportContent: (reportedUserId: string, reason: string, messageId?: string | null) => Promise<void>
  startOrOpenDirectChat: (identifier: string) => Promise<string | null>
  startChatWithProfile: (target: Profile) => Promise<string | null>
  openPersonalNote: () => Promise<string | null>
  searchContacts: (query: string) => Promise<Profile[]>
  isProfileIdentifierTaken: (input: { email?: string | null; phone?: string | null }) => Promise<boolean>
  getProfile: (userId: string) => Promise<Profile | null>
  uploadAvatar: (file: File) => Promise<string>
  getMyMediaUsage: () => Promise<Array<{ conversationId: string; bytes: number; count: number }>>
  deleteMyMedia: (conversationId?: string, olderThanDays?: number) => Promise<number>
}

const AppContext = createContext<AppValue | null>(null)

type MessageWithReactions = Message & { message_reactions?: Reaction[] }

function expiredOrClause(): string {
  return `expires_at.is.null,expires_at.gt.${new Date().toISOString()}`
}

/** Remove characters that would break a PostgREST .or() filter expression. */
function orQueryTerm(raw: string): string {
  const trimmed = raw.trim().replace(/[%,"'()\\*]/g, '').trim()
  return /^[+\d\s-]+$/.test(trimmed) ? trimmed.replace(/[\s-]/g, '') : trimmed
}

function contactOrClause(term: string): string {
  return `email.ilike.%${term}%,phone.ilike.%${term}%`
}

export function AppProvider({ children }: { children: ReactNode }) {
  const { profile, session } = useAuth()
  const { playNotificationTone } = useTones()
  const playNotificationToneRef = useRef(playNotificationTone)
  playNotificationToneRef.current = playNotificationTone
  const me = profile?.id || session?.user.id || null

  const [summaries, setSummaries] = useState<ConversationSummary[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [reactions, setReactions] = useState<Reaction[]>([])
  const [starred, setStarred] = useState<StarredMessage[]>([])
  const [profilesById, setProfilesById] = useState<Record<string, Profile>>({})
  const profilesRef = useRef<Record<string, Profile>>({})
  profilesRef.current = profilesById
  const summariesRef = useRef<ConversationSummary[]>([])
  summariesRef.current = summaries
  const [typingByConversation, setTypingByConversation] = useState<
    Record<string, Record<string, number>>
  >({})
  const [blockedIds, setBlockedIds] = useState<string[]>([])
  const [loadingChats, setLoadingChats] = useState(true)
  const [loadingMessages, setLoadingMessages] = useState(false)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [lockedFolderUnlocked, setLockedFolderUnlocked] = useState(() => {
    if (!me) return false
    try {
      return sessionStorage.getItem(`narsitalk-unlocked:${me}`) === '1'
    } catch {
      return false
    }
  })

  const activeIdRef = useRef<string | null>(null)
  const meRef = useRef<string | null>(null)
  const messagesRef = useRef<Message[]>([])
  const refreshTimer = useRef<number | null>(null)
  const reactionTimer = useRef<number | null>(null)
  const typingThrottle = useRef(0)

  activeIdRef.current = activeId
  meRef.current = me
  messagesRef.current = messages

  const notify = useCallback((message: string, kind: ToastItem['kind'] = 'info') => {
    const id = crypto.randomUUID()
    setToasts((prev) => [...prev.slice(-3), { id, message, kind }])
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, 3600)
  }, [])

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const cacheProfiles = useCallback((list: Array<Profile | null | undefined>) => {
    const valid = list.filter((p): p is Profile => Boolean(p?.id))
    if (!valid.length) return
    setProfilesById((prev) => {
      let changed = false
      const next = { ...prev }
      for (const p of valid) {
        if (!next[p.id] || JSON.stringify(next[p.id]) !== JSON.stringify(p)) {
          next[p.id] = p
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [])

  const refreshBlocked = useCallback(async () => {
    if (!meRef.current) return
    const { data } = await supabase
      .from('blocked_users')
      .select('blocker_id, blocked_id')
      .eq('blocker_id', meRef.current)
    setBlockedIds((data || []).map((b) => b.blocked_id))
  }, [])

  const refreshStarred = useCallback(async () => {
    if (!meRef.current) return
    const { data } = await supabase
      .from('starred_messages')
      .select('*, messages(*)')
      .eq('user_id', meRef.current)
      .order('created_at', { ascending: false })
      .limit(300)
    const rows = (data || []).filter(
      (row) => row.messages && !isExpired(row.messages as Message),
    ) as StarredMessage[]
    setStarred(rows)
  }, [])

  const refreshChats = useCallback(async () => {
    const userId = meRef.current
    if (!userId) return
    setLoadingChats(true)
    try {
      const { data: ownMemberships, error: memberError } = await supabase
        .from('conversation_members')
        .select('conversation_id, user_id, is_locked, last_read_at, joined_at, profiles(*)')
        .eq('user_id', userId)
      if (memberError) throw memberError
      const memberships = (ownMemberships || []) as unknown as ConversationMember[]
      if (!memberships.length) {
        setSummaries([])
        setProfilesById({})
        return
      }
      const convIds = memberships.map((m) => m.conversation_id)

      const [convRes, allMembersRes, msgRes] = await Promise.all([
        supabase.from('conversations').select('*').in('id', convIds),
        supabase
          .from('conversation_members')
          .select('conversation_id, user_id, last_read_at, profiles(*)')
          .in('conversation_id', convIds),
        supabase
          .from('messages')
          .select('*')
          .in('conversation_id', convIds)
          .or(expiredOrClause())
          .order('created_at', { ascending: false })
          .limit(1000),
      ])

      const convMap = new Map<string, Conversation>(
        ((convRes.data || []) as Conversation[]).map((c) => [c.id, c]),
      )
      const otherByConv = new Map<string, Profile | null>()
      const otherReadByConv = new Map<string, string | null>()
      const memberCountByConv = new Map<string, number>()
      const allProfiles: Profile[] = []
      for (const m of (allMembersRes.data || []) as unknown as ConversationMember[]) {
        memberCountByConv.set(
          m.conversation_id,
          (memberCountByConv.get(m.conversation_id) || 0) + 1,
        )
        if (m.profiles) {
          allProfiles.push(m.profiles)
          if (m.user_id !== userId) {
            otherByConv.set(m.conversation_id, m.profiles)
            otherReadByConv.set(m.conversation_id, m.last_read_at)
          }
        }
      }
      cacheProfiles(allProfiles)

      const messagesByConv = new Map<string, Message[]>()
      for (const m of (msgRes.data || []) as Message[]) {
        if (isExpired(m)) continue
        const arr = messagesByConv.get(m.conversation_id) || []
        arr.push(m)
        messagesByConv.set(m.conversation_id, arr)
      }

      const nextSummaries: ConversationSummary[] = memberships.map((member) => {
        const convMessages = messagesByConv.get(member.conversation_id) || []
        const lastMessage = convMessages[0] || null
        const unreadCount = convMessages.filter(
          (m) =>
            m.sender_id !== userId &&
            (!member.last_read_at || new Date(m.created_at).getTime() > new Date(member.last_read_at).getTime()),
        ).length
        return {
          conversation: convMap.get(member.conversation_id) || {
            id: member.conversation_id,
            created_at: member.joined_at,
            updated_at: lastMessage?.created_at || member.joined_at,
            pinned_message_id: null,
            disappear_after_seconds: null,
          },
          member,
          other: otherByConv.get(member.conversation_id) || null,
          memberCount: memberCountByConv.get(member.conversation_id) || 1,
          otherLastReadAt:
            otherReadByConv.get(member.conversation_id) ||
            ((memberCountByConv.get(member.conversation_id) || 1) <= 1
              ? member.last_read_at
              : null),
          lastMessage,
          unreadCount,
        }
      })
      nextSummaries.sort(
        (a, b) =>
          new Date(b.conversation.updated_at).getTime() -
          new Date(a.conversation.updated_at).getTime(),
      )
      setSummaries(nextSummaries)
    } catch (err) {
      console.error('refreshChats', err)
    } finally {
      setLoadingChats(false)
    }
  }, [cacheProfiles])

  const scheduleRefreshChats = useCallback(() => {
    if (refreshTimer.current) window.clearTimeout(refreshTimer.current)
    refreshTimer.current = window.setTimeout(() => {
      void refreshChats()
    }, 220)
  }, [refreshChats])

  const loadMessages = useCallback(
    async (conversationId: string) => {
      setLoadingMessages(true)
      try {
        const { data, error } = await supabase
          .from('messages')
          .select('*, message_reactions(*)')
          .eq('conversation_id', conversationId)
          .or(expiredOrClause())
          .order('created_at', { ascending: true })
          .limit(500)
        if (error) throw error
        const rows = ((data || []) as MessageWithReactions[]).filter((m) => !isExpired(m))
        setMessages(rows)
        const allReactions = rows.flatMap((m) => m.message_reactions || [])
        setReactions(allReactions)
        const senderIds = [...new Set(rows.map((m) => m.sender_id))]
        if (senderIds.length) {
          const { data: senders } = await supabase
            .from('profiles')
            .select('*')
            .in('id', senderIds)
          cacheProfiles((senders || []) as Profile[])
        }
      } catch (err) {
        console.error('loadMessages', err)
        notify('Could not load messages', 'error')
      } finally {
        setLoadingMessages(false)
      }
    },
    [cacheProfiles, notify],
  )

  const markRead = useCallback(async (conversationId: string) => {
    const userId = meRef.current
    if (!userId) return
    const nowIso = new Date().toISOString()
    await supabase
      .from('conversation_members')
      .update({ last_read_at: nowIso })
      .eq('conversation_id', conversationId)
      .eq('user_id', userId)
    setSummaries((prev) =>
      prev.map((s) =>
        s.conversation.id === conversationId
          ? {
              ...s,
              member: { ...s.member, last_read_at: nowIso },
              unreadCount: 0,
            }
          : s,
      ),
    )
  }, [])

  const selectConversation = useCallback(
    (id: string | null) => {
      setActiveId(id)
      activeIdRef.current = id
      if (id) {
        void loadMessages(id)
        void markRead(id)
        setTypingByConversation((prev) => ({ ...prev, [id]: {} }))
      } else {
        setMessages([])
        setReactions([])
      }
    },
    [loadMessages, markRead],
  )

  // Merge a Realtime INSERT/UPDATE/DELETE message into the active chat (deduplicated by id)
  const upsertRealtimeMessage = useCallback(
    (message: Message | null, conversationId: string, removed = false) => {
      if (activeIdRef.current !== conversationId) return
      if (!message || removed || isExpired(message)) {
        if (message) {
          setMessages((prev) => prev.filter((m) => m.id !== message.id))
          setReactions((prev) => prev.filter((r) => r.message_id !== message.id))
        }
        return
      }
      setMessages((prev) => {
        const idx = prev.findIndex((m) => m.id === message.id)
        if (idx === -1) return [...prev, message]
        if (JSON.stringify(prev[idx]) === JSON.stringify(message)) return prev
        const next = [...prev]
        next[idx] = message
        return next
      })
      void markRead(conversationId)
    },
    [markRead],
  )

  // Initial data load
  useEffect(() => {
    if (!me) return
    setLockedFolderUnlocked(() => {
      try {
        return sessionStorage.getItem(`narsitalk-unlocked:${me}`) === '1'
      } catch {
        return false
      }
    })
    void refreshChats()
    void refreshBlocked()
    void refreshStarred()
  }, [me, refreshChats, refreshBlocked, refreshStarred])

  // Root-level incoming message notifications. Works regardless of which chat is open,
  // including while the app is in the background / recent apps.
  const notifyIncomingMessage = useCallback(
    async (msg: Message) => {
      const userId = meRef.current
      if (!userId || !msg?.sender_id || !msg.conversation_id) return
      if (msg.sender_id === userId) return
      if (isExpired(msg) || msg.is_deleted || msg.system_type) return

      // Confirm the current user belongs to this conversation. Use loaded chats first,
      // and fall back to conversation_members when chats have not loaded yet.
      const inLoadedChats = summariesRef.current.some(
        (s) => s.conversation.id === msg.conversation_id,
      )
      if (!inLoadedChats) {
        const { data: membership, error: membershipError } = await supabase
          .from('conversation_members')
          .select('conversation_id')
          .eq('conversation_id', msg.conversation_id)
          .eq('user_id', userId)
          .maybeSingle()
        if (membershipError || !membership) return
      }

      const differentConversation = activeIdRef.current !== msg.conversation_id
      const appHidden = document.visibilityState === 'hidden'
      if (!differentConversation && !appHidden) return

      // Play the user's resolved notification tone (custom or admin default).
      playNotificationToneRef.current()

      if (getCurrentNotificationPermission() !== 'granted') return

      let sender = profilesRef.current[msg.sender_id]
      if (!sender) {
        const { data } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', msg.sender_id)
          .maybeSingle()
        if (data) {
          sender = data as Profile
          cacheProfiles([sender])
        }
      }
      const senderName =
        sender?.display_name || sender?.email?.split('@')[0] || 'New message'
      const preview =
        msg.body || (msg.media_type ? `${msg.media_type} message` : 'New message')
      showMessageNotification(senderName, preview, msg.conversation_id)
    },
    [cacheProfiles],
  )

  // Global realtime subscriptions
  useEffect(() => {
    if (!me) return

    const channel = supabase.channel(`narsitalk-data:${me}`)
    channel
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages' },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const old = payload.old as Message
            upsertRealtimeMessage(old, old.conversation_id, true)
            scheduleRefreshChats()
            void refreshStarred()
            return
          }
          const msg = payload.new as Message
          const expired = isExpired(msg)
          if (payload.eventType === 'INSERT' && msg?.sender_id) {
            void notifyIncomingMessage(msg)
          }
          upsertRealtimeMessage(msg, msg.conversation_id, expired)
          scheduleRefreshChats()
          void refreshStarred()
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'message_reactions' },
        () => {
          if (!activeIdRef.current) return
          if (reactionTimer.current) window.clearTimeout(reactionTimer.current)
          reactionTimer.current = window.setTimeout(() => {
            const active = activeIdRef.current
            if (!active) return
            supabase
              .from('message_reactions')
              .select('*')
              .in('message_id', messagesRef.current.map((m) => m.id))
              .then(({ data }) => {
                if (activeIdRef.current === active) setReactions((data || []) as Reaction[])
              })
          }, 180)
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'conversation_members' },
        () => scheduleRefreshChats(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles' },
        (payload) => {
          const p = payload.new as Profile
          if (p?.id) cacheProfiles([p])
          scheduleRefreshChats()
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'starred_messages' },
        () => {
          void refreshStarred()
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'blocked_users' },
        () => void refreshBlocked(),
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current)
      if (reactionTimer.current) window.clearTimeout(reactionTimer.current)
    }
  }, [
    me,
    cacheProfiles,
    scheduleRefreshChats,
    refreshStarred,
    refreshBlocked,
    upsertRealtimeMessage,
    notifyIncomingMessage,
  ])

  // Typing indicator broadcast channel
  useEffect(() => {
    if (!activeId || !me) return
    const convId = activeId
    const channel = supabase.channel(`typing:${convId}`)
    channel
      .on('broadcast', { event: 'TYPING' }, ({ payload }) => {
        const { user_id, isTyping } = payload as { user_id: string; isTyping: boolean }
        if (!user_id || user_id === meRef.current) return
        setTypingByConversation((prev) => {
          const convTyping = { ...(prev[convId] || {}) }
          if (isTyping) convTyping[user_id] = Date.now()
          else delete convTyping[user_id]
          return { ...prev, [convId]: convTyping }
        })
      })
      .subscribe()

    const prune = window.setInterval(() => {
      const cutoff = Date.now() - 3500
      setTypingByConversation((prev) => {
        const convTyping = prev[convId] || {}
        const filtered = Object.fromEntries(
          Object.entries(convTyping).filter(([, ts]) => ts > cutoff),
        )
        if (Object.keys(filtered).length === Object.keys(convTyping).length) return prev
        return { ...prev, [convId]: filtered }
      })
    }, 1000)

    return () => {
      window.clearInterval(prune)
      supabase.removeChannel(channel)
    }
  }, [activeId, me])

  const sendTyping = useCallback((conversationId: string, isTyping: boolean) => {
    if (!meRef.current) return
    const now = Date.now()
    if (isTyping && now - typingThrottle.current < 900) return
    typingThrottle.current = now
    void supabase.channel(`typing:${conversationId}`).send({
      type: 'broadcast',
      event: 'TYPING',
      payload: { user_id: meRef.current, isTyping },
    })
  }, [])

  const sendMessage = useCallback(
    async (input: NewMessageInput): Promise<Message | null> => {
      const userId = meRef.current
      if (!userId || !input.conversationId) return null
      const conv = summaries.find((s) => s.conversation.id === input.conversationId)?.conversation
      const ttl = conv?.disappear_after_seconds ?? null
      const expiresAt = ttl ? new Date(Date.now() + ttl * 1000).toISOString() : null
      const { data, error } = await supabase
        .from('messages')
        .insert({
          conversation_id: input.conversationId,
          sender_id: userId,
          body: input.body ?? '',
          media_url: input.mediaPath ?? null,
          media_type: input.mediaType ?? null,
          file_size_bytes: input.fileSizeBytes ?? 0,
          is_hd: input.isHd ?? false,
          is_view_once: input.isViewOnce ?? false,
          reply_to_id: input.replyToId ?? null,
          expires_at: expiresAt,
        })
        .select('*')
        .single()
      if (error) {
        notify(error.message.includes('suspended') ? 'Your account is suspended' : 'Could not send message', 'error')
        return null
      }
      const msg = data as Message
      if (activeIdRef.current === input.conversationId) {
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]))
      }
      sendTyping(input.conversationId, false)
      scheduleRefreshChats()
      return msg
    },
    [summaries, notify, sendTyping, scheduleRefreshChats],
  )

  const editMessage = useCallback(
    async (messageId: string, body: string) => {
      const { data, error } = await supabase
        .from('messages')
        .update({ body, edited_at: new Date().toISOString() })
        .eq('id', messageId)
        .select('*')
        .single()
      if (error) {
        notify(error.message, 'error')
        return
      }
      setMessages((prev) => prev.map((m) => (m.id === messageId ? (data as Message) : m)))
      void refreshStarred()
    },
    [notify, refreshStarred],
  )

  const deleteMessage = useCallback(
    async (message: Message) => {
      const { data, error } = await supabase
        .from('messages')
        .update({
          is_deleted: true,
          body: '',
          media_url: null,
          media_type: null,
          reply_to_id: null,
          file_size_bytes: 0,
          is_view_once: false,
        })
        .eq('id', message.id)
        .select('*')
        .single()
      if (error) {
        notify(error.message, 'error')
        return
      }
      if (message.media_url && message.sender_id === meRef.current) {
        void deleteMedia([message.media_url]).catch(() => undefined)
      }
      setMessages((prev) => prev.map((m) => (m.id === message.id ? (data as Message) : m)))
      void refreshStarred()
      scheduleRefreshChats()
      notify('Message deleted for everyone', 'success')
    },
    [notify, refreshStarred, scheduleRefreshChats],
  )

  const openViewOnce = useCallback(
    async (message: Message): Promise<string | null> => {
      if (!message.media_url) return null
      try {
        const blob = await downloadMedia(message.media_url)
        const url = URL.createObjectURL(blob)
        const nowIso = new Date().toISOString()
        // Mark viewed first so storage delete policy for view-once recipients passes
        await supabase
          .from('messages')
          .update({ viewed_at: nowIso })
          .eq('id', message.id)
          .is('viewed_at', null)
        await deleteMedia([message.media_url])
        await supabase
          .from('messages')
          .update({ media_url: null })
          .eq('id', message.id)
        setMessages((prev) =>
          prev.map((m) =>
            m.id === message.id ? { ...m, viewed_at: nowIso, media_url: null } : m,
          ),
        )
        return url
      } catch (err) {
        console.error('openViewOnce', err)
        notify('This photo is no longer available', 'error')
        return null
      }
    },
    [notify],
  )

  const toggleReaction = useCallback(async (messageId: string, emoji: string) => {
    const userId = meRef.current
    if (!userId) return
    const existing = reactions.find((r) => r.message_id === messageId && r.user_id === userId)
    if (existing?.emoji === emoji) {
      await supabase.from('message_reactions').delete().eq('id', existing.id)
      setReactions((prev) => prev.filter((r) => r.id !== existing.id))
      return
    }
    if (existing) {
      const { data } = await supabase
        .from('message_reactions')
        .update({ emoji })
        .eq('id', existing.id)
        .select('*')
        .single()
      if (data) setReactions((prev) => prev.map((r) => (r.id === existing.id ? (data as Reaction) : r)))
      return
    }
    const { data } = await supabase
      .from('message_reactions')
      .insert({ message_id: messageId, user_id: userId, emoji })
      .select('*')
      .single()
    if (data) setReactions((prev) => [...prev, data as Reaction])
  }, [reactions])

  const toggleStar = useCallback(
    async (messageId: string) => {
      const userId = meRef.current
      if (!userId) return
      const exists = starred.some((s) => s.message_id === messageId)
      if (exists) {
        await supabase
          .from('starred_messages')
          .delete()
          .eq('user_id', userId)
          .eq('message_id', messageId)
        setStarred((prev) => prev.filter((s) => s.message_id !== messageId))
        notify('Removed from starred messages')
      } else {
        const { error } = await supabase
          .from('starred_messages')
          .insert({ user_id: userId, message_id: messageId })
        if (error) {
          notify(error.message, 'error')
          return
        }
        notify('Starred', 'success')
        void refreshStarred()
      }
    },
    [starred, notify, refreshStarred],
  )

  const togglePin = useCallback(
    async (messageId: string | null) => {
      const convId = activeIdRef.current
      if (!convId) return
      const current = summaries.find((s) => s.conversation.id === convId)?.conversation
        .pinned_message_id
      const next = current === messageId ? null : messageId
      const { error } = await supabase
        .from('conversations')
        .update({ pinned_message_id: next })
        .eq('id', convId)
      if (error) {
        notify(error.message, 'error')
        return
      }
      setSummaries((prev) =>
        prev.map((s) =>
          s.conversation.id === convId
            ? { ...s, conversation: { ...s.conversation, pinned_message_id: next } }
            : s,
        ),
      )
      notify(next ? 'Message pinned' : 'Message unpinned', 'success')
    },
    [summaries, notify],
  )

  const setDisappearTimer = useCallback(
    async (seconds: number | null) => {
      const convId = activeIdRef.current
      if (!convId) return
      const { error } = await supabase
        .from('conversations')
        .update({ disappear_after_seconds: seconds })
        .eq('id', convId)
      if (error) {
        notify(error.message, 'error')
        return
      }
      setSummaries((prev) =>
        prev.map((s) =>
          s.conversation.id === convId
            ? { ...s, conversation: { ...s.conversation, disappear_after_seconds: seconds } }
            : s,
        ),
      )
      notify(seconds ? 'Disappearing messages enabled' : 'Disappearing messages off', 'success')
    },
    [notify],
  )

  const setChatLocked = useCallback(
    async (conversationId: string, locked: boolean) => {
      const { error } = await supabase
        .from('conversation_members')
        .update({ is_locked: locked })
        .eq('conversation_id', conversationId)
        .eq('user_id', meRef.current || '')
      if (error) {
        notify(error.message, 'error')
        return
      }
      setSummaries((prev) =>
        prev.map((s) =>
          s.conversation.id === conversationId
            ? { ...s, member: { ...s.member, is_locked: locked } }
            : s,
        ),
      )
      notify(locked ? 'Chat moved to Locked Chats' : 'Chat unlocked', 'success')
    },
    [notify],
  )

  const setChatPin = useCallback(
    async (pin: string) => {
      const hash = await hashPin(pin, meRef.current || '')
      await supabase
        .from('profiles')
        .update({ chat_lock_pin_hash: hash })
        .eq('id', meRef.current || '')
      cacheLocalPinHash(meRef.current || '', hash)
      notify('Chat lock PIN saved', 'success')
    },
    [notify],
  )

  const verifyChatPin = useCallback(
    async (pin: string): Promise<boolean> => {
      const hash = await hashPin(pin, meRef.current || '')
      const stored = profile?.chat_lock_pin_hash || getLocalPinHash(meRef.current || '')
      if (!stored) return false
      if (hash === stored) {
        cacheLocalPinHash(meRef.current || '', hash)
        return true
      }
      return false
    },
    [profile?.chat_lock_pin_hash],
  )

  const unlockLockedFolder = useCallback(() => {
    setLockedFolderUnlocked(true)
    try {
      if (me) sessionStorage.setItem(`narsitalk-unlocked:${me}`, '1')
    } catch {
      // ignore
    }
  }, [me])

  const relockLockedFolder = useCallback(() => {
    setLockedFolderUnlocked(false)
    if (me) {
      try {
        sessionStorage.removeItem(`narsitalk-unlocked:${me}`)
      } catch {
        // ignore
      }
    }
    if (activeIdRef.current) {
      const locked = summaries.some(
        (s) => s.conversation.id === activeIdRef.current && s.member.is_locked,
      )
      if (locked) selectConversation(null)
    }
  }, [me, summaries, selectConversation])

  const blockUser = useCallback(
    async (userId: string) => {
      const { error } = await supabase
        .from('blocked_users')
        .insert({ blocker_id: meRef.current || '', blocked_id: userId })
      if (error && !error.message.includes('duplicate')) {
        notify(error.message, 'error')
        return
      }
      setBlockedIds((prev) => [...new Set([...prev, userId])])
      notify('User blocked', 'success')
    },
    [notify],
  )

  const unblockUser = useCallback(
    async (userId: string) => {
      await supabase
        .from('blocked_users')
        .delete()
        .eq('blocker_id', meRef.current || '')
        .eq('blocked_id', userId)
      setBlockedIds((prev) => prev.filter((id) => id !== userId))
      notify('User unblocked', 'success')
    },
    [notify],
  )

  const reportContent = useCallback(
    async (reportedUserId: string, reason: string, messageId?: string | null) => {
      const { error } = await supabase.from('reports').insert({
        reporter_id: meRef.current || '',
        reported_user_id: reportedUserId,
        message_id: messageId || null,
        reason,
      })
      if (error) {
        notify(error.message, 'error')
        return
      }
      notify('Report submitted. Our admins will review it.', 'success')
    },
    [notify],
  )

  const getProfile = useCallback(async (userId: string): Promise<Profile | null> => {
    if (profilesById[userId]) return profilesById[userId]
    const { data } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle()
    if (data) cacheProfiles([data as Profile])
    return (data as Profile) || null
  }, [profilesById, cacheProfiles])

  /** Case-insensitive contact lookup by email or mobile number. */
  const searchContacts = useCallback(async (query: string): Promise<Profile[]> => {
    const q = orQueryTerm(query)
    if (!q) return []
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .or(contactOrClause(q))
      .limit(30)
    if (error) {
      notify('Could not search contacts', 'error')
      return []
    }
    return (data || []) as Profile[]
  }, [notify])

  /** Returns true when the email or mobile is already used by another profile. */
  const isProfileIdentifierTaken = useCallback(
    async (input: { email?: string | null; phone?: string | null }): Promise<boolean> => {
      const email = input.email?.trim().toLowerCase() || ''
      const phone = input.phone?.trim() || ''
      const phoneDigits = phone ? digitsOnly(normalizePhone(phone)) : ''
      const terms = [email, phoneDigits || phone].map(orQueryTerm).filter(Boolean)
      if (!terms.length) return false
      const { data } = await supabase
        .from('profiles')
        .select('id, email, phone')
        .or(terms.map(contactOrClause).join(','))
        .limit(100)
      return ((data || []) as Array<{ id: string; email: string | null; phone: string | null }>).some(
        (p) =>
          p.id !== meRef.current &&
          ((email && p.email?.trim().toLowerCase() === email) ||
            (phoneDigits && p.phone && digitsOnly(normalizePhone(p.phone)) === phoneDigits)),
      )
    },
    [],
  )

  const findOrCreateDirectChat = useCallback(
    async (targetId: string): Promise<string | null> => {
      const userId = meRef.current
      if (!userId || !targetId) return null
      const isSelf = targetId === userId
      if (!isSelf && blockedIds.includes(targetId)) {
        notify('You blocked this user. Unblock them from chat info to chat.', 'error')
        return null
      }

      const existing = summaries.find((s) =>
        isSelf ? isPersonalNote(s) : s.memberCount >= 2 && s.other?.id === targetId,
      )
      if (existing) return existing.conversation.id

      const { data: created, error: createError } = await supabase
        .from('conversations')
        .insert({})
        .select('*')
        .single()
      if (createError || !created) {
        notify(createError?.message || 'Could not create conversation', 'error')
        return null
      }
      const convId = (created as Conversation).id
      const members = isSelf
        ? [{ conversation_id: convId, user_id: userId }]
        : [
            { conversation_id: convId, user_id: userId },
            { conversation_id: convId, user_id: targetId },
          ]
      const { error: memberError } = await supabase.from('conversation_members').insert(members)
      if (memberError) {
        await supabase.from('conversations').delete().eq('id', convId)
        if (isDuplicateKeyError(memberError)) {
          await refreshChats()
          const { data: mine } = await supabase
            .from('conversation_members')
            .select('conversation_id')
            .eq('user_id', userId)
          const convs = (mine || []).map((m) => m.conversation_id)
          if (convs.length) {
            const { data: allMembers } = await supabase
              .from('conversation_members')
              .select('conversation_id, user_id')
              .in('conversation_id', convs)
            const byConv = new Map<string, string[]>()
            for (const row of allMembers || []) {
              byConv.set(row.conversation_id, [
                ...(byConv.get(row.conversation_id) || []),
                row.user_id,
              ])
            }
            for (const [id, ids] of byConv) {
              if (
                isSelf
                  ? ids.length === 1 && ids[0] === userId
                  : ids.length >= 2 && ids.includes(targetId)
              ) {
                return id
              }
            }
          }
        }
        notify(memberError.message.includes('blocked') ? 'Messaging is blocked' : memberError.message, 'error')
        return null
      }
      await refreshChats()
      return convId
    },
    [summaries, blockedIds, refreshChats, notify],
  )

  const openPersonalNote = useCallback(
    () => findOrCreateDirectChat(meRef.current || ''),
    [findOrCreateDirectChat],
  )

  const startChatWithProfile = useCallback(
    async (target: Profile): Promise<string | null> => {
      cacheProfiles([target])
      return findOrCreateDirectChat(target.id)
    },
    [cacheProfiles, findOrCreateDirectChat],
  )

  const startOrOpenDirectChat = useCallback(
    async (identifier: string): Promise<string | null> => {
      const clean = decodeURIComponent(identifier).trim()
      const userId = meRef.current
      if (!userId || !clean) return null
      const q = orQueryTerm(clean)
      if (!q) return null

      const { data } = await supabase
        .from('profiles')
        .select('*')
        .or(contactOrClause(q))
        .limit(100)
      const candidates = (data || []) as Profile[]
      const cleanLower = clean.toLowerCase()
      let target: Profile | null =
        candidates.find((p) => p.email?.trim().toLowerCase() === cleanLower) || null
      const digits = digitsOnly(normalizePhone(clean))
      if (!target && digits.length >= 5) {
        target =
          candidates.find((p) => p.phone && digitsOnly(normalizePhone(p.phone)) === digits) ||
          candidates.find((p) => p.phone && digitsOnly(normalizePhone(p.phone)).endsWith(digits)) ||
          null
      }

      if (!target) {
        notify(`No NarsiTalk account found for "${clean}"`, 'error')
        return null
      }
      return findOrCreateDirectChat(target.id)
    },
    [findOrCreateDirectChat, notify],
  )

  const uploadAvatar = useCallback(
    async (file: File): Promise<string> => {
      const { path } = await uploadMedia(
        meRef.current || '',
        'avatars',
        file,
        file.name.split('.').pop() || 'jpg',
        file.type,
      )
      return path
    },
    [],
  )

  const getMyMediaUsage = useCallback(async () => {
    if (!meRef.current) return []
    const { data } = await supabase
      .from('messages')
      .select('conversation_id, file_size_bytes, media_url, created_at')
      .eq('sender_id', meRef.current)
      .not('media_url', 'is', null)
      .not('media_type', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1000)
    const map = new Map<string, { conversationId: string; bytes: number; count: number }>()
    for (const row of data || []) {
      const entry = map.get(row.conversation_id) || {
        conversationId: row.conversation_id,
        bytes: 0,
        count: 0,
      }
      entry.bytes += Number(row.file_size_bytes) || 0
      entry.count += 1
      map.set(row.conversation_id, entry)
    }
    return [...map.values()].sort((a, b) => b.bytes - a.bytes)
  }, [])

  const deleteMyMedia = useCallback(
    async (conversationId?: string, olderThanDays?: number): Promise<number> => {
      const userId = meRef.current
      if (!userId) return 0
      let query = supabase
        .from('messages')
        .select('id, media_url, created_at, conversation_id')
        .eq('sender_id', userId)
        .not('media_url', 'is', null)
      if (conversationId) query = query.eq('conversation_id', conversationId)
      if (olderThanDays && olderThanDays > 0) {
        const cutoff = new Date(Date.now() - olderThanDays * 86400000).toISOString()
        query = query.lt('created_at', cutoff)
      }
      const { data, error } = await query.limit(500)
      if (error || !data?.length) return 0
      const paths = data.map((d) => d.media_url as string).filter(Boolean)
      await deleteMedia(paths)
      await supabase
        .from('messages')
        .update({ media_url: null, media_type: null, file_size_bytes: 0, is_view_once: false })
        .in(
          'id',
          data.map((d) => d.id),
        )
      if (activeIdRef.current) void loadMessages(activeIdRef.current)
      void refreshChats()
      void refreshStarred()
      notify(`Deleted ${paths.length} media file${paths.length === 1 ? '' : 's'}`, 'success')
      return paths.length
    },
    [loadMessages, refreshChats, refreshStarred, notify],
  )

  const lockedChatIds = useMemo(
    () => new Set(summaries.filter((s) => s.member.is_locked).map((s) => s.conversation.id)),
    [summaries],
  )

  const value: AppValue = {
    summaries,
    activeId,
    messages,
    reactions,
    starred,
    profilesById,
    typingByConversation,
    blockedIds,
    lockedChatIds,
    lockedFolderUnlocked,
    loadingChats,
    loadingMessages,
    toasts,
    notify,
    dismissToast,
    selectConversation,
    upsertRealtimeMessage,
    refreshChats,
    refreshStarred,
    sendMessage,
    editMessage,
    deleteMessage,
    openViewOnce,
    toggleReaction,
    toggleStar,
    togglePin,
    setDisappearTimer,
    markRead,
    sendTyping,
    setChatLocked,
    setChatPin,
    verifyChatPin,
    unlockLockedFolder,
    relockLockedFolder,
    blockUser,
    unblockUser,
    reportContent,
    startOrOpenDirectChat,
    startChatWithProfile,
    openPersonalNote,
    searchContacts,
    isProfileIdentifierTaken,
    getProfile,
    uploadAvatar,
    getMyMediaUsage,
    deleteMyMedia,
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp(): AppValue {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside AppProvider')
  return ctx
}

export type { BlockedUser, Report }
