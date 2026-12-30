import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Bell, BellRing, Loader2, Play, Save, Upload } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useApp } from '../../context/AppContext'
import { useTones } from '../../context/ToneContext'
import {
  BUILT_IN_NOTIFICATION_TONES,
  BUILT_IN_RINGTONES,
  isToneUrl,
  toneFileExtension,
  toneLabel,
  type ToneKind,
  type ToneOption,
} from '../../lib/tones'

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024

function validateAudioFile(file: File): string {
  const ext = file.name.split('.').pop()?.toLowerCase() || ''
  const mime = (file.type || '').toLowerCase()
  if (
    !['mp3', 'wav', 'ogg'].includes(ext) &&
    !/audio\/(mpeg|mp3|wav|ogg|x-wav|wave)/.test(mime)
  ) {
    throw new Error('Please choose an MP3, WAV, or OGG audio file')
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('Tone file must be smaller than 5 MB')
  }
  return toneFileExtension(file)
}

export function AdminToneManager() {
  const { notify } = useApp()
  const {
    adminRingtone,
    adminNotificationTone,
    refreshAdminTones,
    previewTone,
  } = useTones()

  const [ringtone, setRingtone] = useState(adminRingtone)
  const [notificationTone, setNotificationTone] = useState(adminNotificationTone)
  const [ringtoneUrl, setRingtoneUrl] = useState(isToneUrl(adminRingtone) ? adminRingtone : '')
  const [notificationUrl, setNotificationUrl] = useState(
    isToneUrl(adminNotificationTone) ? adminNotificationTone : '',
  )
  const [uploading, setUploading] = useState<ToneKind | null>(null)
  const [saving, setSaving] = useState(false)

  const ringInputRef = useRef<HTMLInputElement>(null)
  const notifInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setRingtone(adminRingtone)
    setRingtoneUrl(isToneUrl(adminRingtone) ? adminRingtone : '')
  }, [adminRingtone])

  useEffect(() => {
    setNotificationTone(adminNotificationTone)
    setNotificationUrl(isToneUrl(adminNotificationTone) ? adminNotificationTone : '')
  }, [adminNotificationTone])

  const uploadTone = async (kind: ToneKind, file?: File) => {
    if (!file) return
    setUploading(kind)
    try {
      const ext = validateAudioFile(file)
      const path = `defaults/${kind}-${Date.now()}.${ext}`
      const { error } = await supabase.storage.from('tones').upload(path, file, {
        upsert: true,
        contentType: file.type || `audio/${ext}`,
      })
      if (error) throw error
      const { data } = supabase.storage.from('tones').getPublicUrl(path)
      const publicUrl = data.publicUrl
      if (kind === 'ringtone') {
        setRingtone(publicUrl)
        setRingtoneUrl(publicUrl)
      } else {
        setNotificationTone(publicUrl)
        setNotificationUrl(publicUrl)
      }
      notify(
        `${kind === 'ringtone' ? 'Ringtone' : 'Notification tone'} uploaded — save to publish`,
        'success',
      )
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not upload audio file', 'error')
    } finally {
      setUploading(null)
      const input = kind === 'ringtone' ? ringInputRef.current : notifInputRef.current
      if (input) input.value = ''
    }
  }

  const saveSettings = async () => {
    setSaving(true)
    try {
      const { error } = await supabase.from('app_settings').upsert(
        {
          id: 1,
          default_ringtone_url: ringtone,
          default_notification_tone_url: notificationTone,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' },
      )
      if (error) throw error
      await refreshAdminTones()
      notify('Default tones saved — applied to all users', 'success')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save default tones', 'error')
    } finally {
      setSaving(false)
    }
  }

  const renderTone = (
    kind: ToneKind,
    title: string,
    icon: ReactNode,
    value: string,
    setValue: (value: string) => void,
    urlDraft: string,
    setUrlDraft: (value: string) => void,
    options: ToneOption[],
    fileRef: React.RefObject<HTMLInputElement>,
  ) => {
    const isCustom = isToneUrl(value)
    return (
      <div className="surface-2 space-y-2.5 rounded-xl border border-theme p-3.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-main">
            {icon} {title}
          </h3>
          <span className="truncate text-[11px] text-muted" title={toneLabel(value)}>
            {toneLabel(value)}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <select
            value={isCustom ? '__custom__' : value}
            onChange={(e) => {
              if (e.target.value === '__custom__') return
              setValue(e.target.value)
              setUrlDraft('')
            }}
            className="surface min-w-0 flex-1 rounded-xl border border-theme px-2.5 py-2 text-xs text-main outline-none focus:border-violet-500"
          >
            {options.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
            {isCustom && <option value="__custom__">Custom audio URL / uploaded file</option>}
            {!isCustom && !options.some((t) => t.id === value) && (
              <option value={value}>{value}</option>
            )}
          </select>
          <button
            type="button"
            onClick={() => previewTone(kind, value)}
            title="Preview tone"
            aria-label={`Preview ${title}`}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-theme surface text-violet-400 hover-theme"
          >
            <Play className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading === kind}
            title="Upload MP3, WAV, or OGG"
            aria-label={`Upload ${title}`}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-theme surface text-violet-400 hover-theme disabled:opacity-50"
          >
            {uploading === kind ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".mp3,.wav,.ogg,audio/mpeg,audio/wav,audio/ogg"
            className="hidden"
            onChange={(e) => void uploadTone(kind, e.target.files?.[0])}
          />
        </div>

        <input
          value={urlDraft}
          onChange={(e) => {
            const next = e.target.value
            setUrlDraft(next)
            const trimmed = next.trim()
            if (!trimmed) {
              setValue(options[0]?.id || 'builtin:classic')
              return
            }
            if (isToneUrl(trimmed)) setValue(trimmed)
          }}
          onBlur={() => {
            if (urlDraft.trim() && !isToneUrl(urlDraft)) {
              setUrlDraft(isToneUrl(value) ? value : '')
            }
          }}
          placeholder="Or paste an audio URL (https://…/tone.mp3)"
          className="surface w-full rounded-xl border border-theme px-2.5 py-2 text-xs text-main outline-none focus:border-violet-500"
        />
      </div>
    )
  }

  return (
    <div className="surface max-w-3xl space-y-4 rounded-2xl border p-5">
      <div>
        <h2 className="flex items-center gap-2 text-sm font-semibold text-main">
          <BellRing className="h-4 w-4 text-violet-400" /> Global Ringtone &amp; Notification Tone
        </h2>
        <p className="mt-1 text-xs text-muted">
          Choose a built-in tone, upload a custom MP3/WAV/OGG, or paste an audio URL. Saving
          updates the default tone for every NarsiTalk user in realtime.
        </p>
      </div>

      {renderTone(
        'ringtone',
        'Default Call Ringtone',
        <BellRing className="h-4 w-4 text-violet-400" />,
        ringtone,
        setRingtone,
        ringtoneUrl,
        setRingtoneUrl,
        BUILT_IN_RINGTONES,
        ringInputRef,
      )}

      {renderTone(
        'notification',
        'Default Message Notification Tone',
        <Bell className="h-4 w-4 text-violet-400" />,
        notificationTone,
        setNotificationTone,
        notificationUrl,
        setNotificationUrl,
        BUILT_IN_NOTIFICATION_TONES,
        notifInputRef,
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void saveSettings()}
          disabled={saving || uploading !== null}
          className="flex items-center gap-1.5 rounded-xl bg-gradient-purple px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          {saving ? 'Saving…' : 'Save default tones'}
        </button>
        <button
          type="button"
          onClick={() => void refreshAdminTones()}
          disabled={saving}
          className="rounded-xl border border-theme surface-2 px-4 py-2.5 text-xs font-medium text-muted hover-theme disabled:opacity-50"
        >
          Reload current defaults
        </button>
      </div>
    </div>
  )
}
