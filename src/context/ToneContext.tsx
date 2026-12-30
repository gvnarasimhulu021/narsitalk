import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { supabase } from '../lib/supabase'
import { playMessageTone, setIncomingToneSource } from '../lib/callAudio'
import {
  clearUserTones,
  DEFAULT_NOTIFICATION_TONE,
  DEFAULT_RINGTONE,
  normalizeTone,
  readUserTone,
  writeUserTone,
  type ToneKind,
} from '../lib/tones'

interface AppSettingsRow {
  id: number
  default_ringtone_url: string | null
  default_notification_tone_url: string | null
  updated_at?: string
}

interface ToneValue {
  adminRingtone: string
  adminNotificationTone: string
  adminSettings: AppSettingsRow | null
  userRingtone: string
  userNotificationTone: string
  resolvedRingtone: string
  resolvedNotificationTone: string
  setUserRingtone: (value: string) => boolean
  setUserNotificationTone: (value: string) => boolean
  resetToAdmin: () => void
  refreshAdminTones: () => Promise<void>
  playNotificationTone: () => void
  previewTone: (kind: ToneKind, choice: string) => void
}

const ToneContext = createContext<ToneValue | null>(null)

export function ToneProvider({ children }: { children: ReactNode }) {
  const [adminSettings, setAdminSettings] = useState<AppSettingsRow | null>(null)
  const [adminRingtone, setAdminRingtone] = useState(DEFAULT_RINGTONE)
  const [adminNotificationTone, setAdminNotificationTone] = useState(DEFAULT_NOTIFICATION_TONE)
  const [userRingtone, setUserRingtoneState] = useState(() => readUserTone('ringtone'))
  const [userNotificationTone, setUserNotificationToneState] = useState(() =>
    readUserTone('notification'),
  )

  const applyRow = useCallback((row: AppSettingsRow) => {
    if (row.id !== 1) return
    setAdminSettings(row)
    setAdminRingtone(normalizeTone(row.default_ringtone_url, DEFAULT_RINGTONE))
    setAdminNotificationTone(
      normalizeTone(row.default_notification_tone_url, DEFAULT_NOTIFICATION_TONE),
    )
  }, [])

  const refreshAdminTones = useCallback(async () => {
    const { data } = await supabase
      .from('app_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle()
    if (data) applyRow(data as AppSettingsRow)
  }, [applyRow])

  // Every client subscribes to global admin default tones via Supabase Realtime.
  useEffect(() => {
    let active = true
    void supabase
      .from('app_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle()
      .then(({ data }) => {
        if (active && data) applyRow(data as AppSettingsRow)
      })

    const channel = supabase
      .channel('narsitalk:app-settings')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_settings' },
        (payload) => {
          if (payload.eventType === 'DELETE') return
          applyRow(payload.new as AppSettingsRow)
        },
      )
      .subscribe()

    return () => {
      active = false
      supabase.removeChannel(channel)
    }
  }, [applyRow])

  const resolvedRingtone =
    userRingtone === 'default' ? adminRingtone : normalizeTone(userRingtone, adminRingtone)
  const resolvedNotificationTone =
    userNotificationTone === 'default'
      ? adminNotificationTone
      : normalizeTone(userNotificationTone, adminNotificationTone)

  useEffect(() => {
    setIncomingToneSource(resolvedRingtone)
  }, [resolvedRingtone])

  const setUserRingtone = useCallback((value: string) => {
    if (!writeUserTone('ringtone', value)) return false
    setUserRingtoneState(value)
    return true
  }, [])

  const setUserNotificationTone = useCallback((value: string) => {
    if (!writeUserTone('notification', value)) return false
    setUserNotificationToneState(value)
    return true
  }, [])

  const resetToAdmin = useCallback(() => {
    clearUserTones()
    setUserRingtoneState('default')
    setUserNotificationToneState('default')
  }, [])

  const playNotificationTone = useCallback(() => {
    playMessageTone(resolvedNotificationTone)
  }, [resolvedNotificationTone])

  const previewTone = useCallback(
    (kind: ToneKind, choice: string) => {
      const tone =
        choice === 'default'
          ? kind === 'ringtone'
            ? adminRingtone
            : adminNotificationTone
          : choice
      playMessageTone(tone)
    },
    [adminRingtone, adminNotificationTone],
  )

  return (
    <ToneContext.Provider
      value={{
        adminRingtone,
        adminNotificationTone,
        adminSettings,
        userRingtone,
        userNotificationTone,
        resolvedRingtone,
        resolvedNotificationTone,
        setUserRingtone,
        setUserNotificationTone,
        resetToAdmin,
        refreshAdminTones,
        playNotificationTone,
        previewTone,
      }}
    >
      {children}
    </ToneContext.Provider>
  )
}

export function useTones(): ToneValue {
  const ctx = useContext(ToneContext)
  if (!ctx) throw new Error('useTones must be used inside ToneProvider')
  return ctx
}
