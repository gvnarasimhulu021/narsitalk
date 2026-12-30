import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { getCurrentNotificationPermission } from '../lib/notifications'
import { subscribeUserToPush } from '../lib/push'
import type { Announcement, Profile } from '../lib/types'

interface AuthValue {
  session: Session | null
  profile: Profile | null
  loading: boolean
  isAdmin: boolean
  isBanned: boolean
  announcements: Announcement[]
  refreshProfile: () => Promise<Profile | null>
  updateProfile: (patch: Partial<Profile>) => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [announcements, setAnnouncements] = useState<Announcement[]>([])
  const presenceChannel = useRef<ReturnType<typeof supabase.channel> | null>(null)

  const loadProfile = useCallback(async (userId: string): Promise<Profile | null> => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle()
      if (data) {
        setProfile(data as Profile)
        return data as Profile
      }
      if (error) break
      await new Promise((r) => setTimeout(r, 250))
    }
    return null
  }, [])

  useEffect(() => {
    let active = true
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return
      setSession(data.session)
      if (data.session?.user.id) {
        if (getCurrentNotificationPermission() === 'granted') void subscribeUserToPush()
        await loadProfile(data.session.user.id)
      }
      setLoading(false)
    })

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      if (nextSession?.user.id) {
        if (getCurrentNotificationPermission() === 'granted') void subscribeUserToPush()
        void loadProfile(nextSession.user.id)
      } else {
        setProfile(null)
        setAnnouncements([])
      }
      setLoading(false)
    })

    return () => {
      active = false
      sub.subscription.unsubscribe()
    }
  }, [loadProfile])

  // Presence heartbeat + profile realtime + announcements
  useEffect(() => {
    const userId = session?.user.id
    if (!userId) return

    const goOnline = async () => {
      await supabase
        .from('profiles')
        .update({ is_online: true, last_seen: new Date().toISOString() })
        .eq('id', userId)
    }
    const goOffline = async () => {
      await supabase
        .from('profiles')
        .update({ is_online: false, last_seen: new Date().toISOString() })
        .eq('id', userId)
    }

    void goOnline()

    const channel = supabase.channel('presence:online', {
      config: { presence: { key: userId } },
    })
    channel
      .on('presence', { event: 'sync' }, () => {
        // Other clients derive online status from presence sync + profiles table
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({ user_id: userId, online_at: new Date().toISOString() })
        }
      })
    presenceChannel.current = channel

    const profileSub = supabase
      .channel(`profile:${userId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${userId}` },
        (payload) => {
          setProfile((prev) => ({ ...(prev || {}), ...(payload.new as Profile) }) as Profile)
        },
      )
      .subscribe()

    const loadAnnouncements = async () => {
      const { data } = await supabase
        .from('announcements')
        .select('*')
        .eq('is_active', true)
        .order('created_at', { ascending: false })
        .limit(1)
      setAnnouncements((data as Announcement[]) || [])
    }
    void loadAnnouncements()

    const announcementSub = supabase
      .channel('announcements:global')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements' }, () => {
        void loadAnnouncements()
      })
      .subscribe()

    const tick = window.setInterval(() => {
      if (document.visibilityState === 'visible') void goOnline()
    }, 45000)

    const onVisibility = () => {
      if (document.visibilityState === 'visible') void goOnline()
      else void goOffline()
    }
    const onPageHide = () => {
      void goOffline()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)

    return () => {
      window.clearInterval(tick)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
      supabase.removeChannel(channel)
      supabase.removeChannel(profileSub)
      supabase.removeChannel(announcementSub)
      presenceChannel.current = null
      void goOffline()
    }
  }, [session?.user.id])

  const refreshProfile = useCallback(async () => {
    if (!session?.user.id) return null
    return loadProfile(session.user.id)
  }, [session?.user.id, loadProfile])

  const updateProfile = useCallback(
    async (patch: Partial<Profile>) => {
      if (!session?.user.id) throw new Error('Not signed in')
      const { data, error } = await supabase
        .from('profiles')
        .update(patch)
        .eq('id', session.user.id)
        .select('*')
        .single()
      if (error) throw error
      setProfile(data as Profile)
    },
    [session?.user.id],
  )

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
    setSession(null)
    setProfile(null)
    setAnnouncements([])
  }, [])

  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        loading,
        isAdmin: Boolean(profile?.is_admin),
        isBanned: Boolean(profile?.is_banned),
        announcements,
        refreshProfile,
        updateProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
