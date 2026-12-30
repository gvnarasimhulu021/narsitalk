import { useRef, useState } from 'react'
import { BellRing, Play, RotateCcw, Upload } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { useTones } from '../../context/ToneContext'
import {
  BUILT_IN_NOTIFICATION_TONES,
  BUILT_IN_RINGTONES,
  isToneUrl,
  readAudioFileAsDataUrl,
  toneLabel,
  type ToneKind,
} from '../../lib/tones'

export function ToneSettings() {
  const { notify } = useApp()
  const {
    adminRingtone,
    adminNotificationTone,
    userRingtone,
    userNotificationTone,
    setUserRingtone,
    setUserNotificationTone,
    resetToAdmin,
    previewTone,
  } = useTones()

  const ringFileRef = useRef<HTMLInputElement>(null)
  const notifFileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<ToneKind | null>(null)

  const handleUpload = async (kind: ToneKind, file?: File) => {
    if (!file) return
    setBusy(kind)
    try {
      const dataUrl = await readAudioFileAsDataUrl(file)
      const ok =
        kind === 'ringtone' ? setUserRingtone(dataUrl) : setUserNotificationTone(dataUrl)
      if (!ok) throw new Error('Not enough browser storage for this tone')
      notify(`${kind === 'ringtone' ? 'Call ringtone' : 'Notification tone'} updated`, 'success')
      previewTone(kind, dataUrl)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save audio file', 'error')
    } finally {
      setBusy(null)
      const input = kind === 'ringtone' ? ringFileRef.current : notifFileRef.current
      if (input) input.value = ''
    }
  }

  const renderRow = (
    kind: ToneKind,
    title: string,
    value: string,
    options: typeof BUILT_IN_RINGTONES,
    defaultTone: string,
    setValue: (v: string) => boolean,
    fileRef: React.RefObject<HTMLInputElement>,
  ) => {
    const customValue = isToneUrl(value) && value !== defaultTone ? value : null
    return (
      <div className="space-y-1.5">
        <label className="block text-xs font-medium text-muted">{title}</label>
        <div className="flex items-center gap-1.5">
          <select
            value={customValue ? '__custom__' : value}
            onChange={(e) => {
              if (e.target.value === '__custom__') return
              setValue(e.target.value)
              previewTone(kind, e.target.value)
            }}
            className="surface-2 min-w-0 flex-1 rounded-xl border border-theme px-2.5 py-2 text-xs text-main outline-none focus:border-violet-500"
          >
            <option value="default">Use admin default ({toneLabel(defaultTone)})</option>
            {options.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
            {customValue && <option value="__custom__">Custom uploaded tone</option>}
          </select>
          <button
            type="button"
            onClick={() => previewTone(kind, value === 'default' ? defaultTone : value)}
            title="Preview tone"
            aria-label={`Preview ${title}`}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-theme surface-2 text-violet-400 hover-theme"
          >
            <Play className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy === kind}
            title="Upload MP3, WAV, or OGG"
            aria-label={`Upload ${title}`}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-theme surface-2 text-violet-400 hover-theme disabled:opacity-50"
          >
            <Upload className="h-4 w-4" />
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".mp3,.wav,.ogg,audio/mpeg,audio/wav,audio/ogg"
            className="hidden"
            onChange={(e) => void handleUpload(kind, e.target.files?.[0])}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="surface-2 space-y-3 rounded-xl border border-theme p-3.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold text-main">
          <BellRing className="h-4 w-4 text-violet-400" /> Ringtones &amp; notification sounds
        </h3>
        <button
          type="button"
          onClick={() => {
            resetToAdmin()
            notify('Reset to admin default tones', 'success')
          }}
          className="flex items-center gap-1 rounded-lg border border-theme px-2 py-1 text-[10px] font-semibold text-muted hover-theme"
          title="Reset to Default (Admin)"
        >
          <RotateCcw className="h-3 w-3" /> Reset to Default (Admin)
        </button>
      </div>
      {renderRow(
        'ringtone',
        'Call ringtone',
        userRingtone,
        BUILT_IN_RINGTONES,
        adminRingtone,
        setUserRingtone,
        ringFileRef,
      )}
      {renderRow(
        'notification',
        'Message notification tone',
        userNotificationTone,
        BUILT_IN_NOTIFICATION_TONES,
        adminNotificationTone,
        setUserNotificationTone,
        notifFileRef,
      )}
      <p className="text-[10px] text-muted">
        Uploaded tones stay on this device (MP3/WAV/OGG, max 1.5 MB). Admin defaults sync
        automatically to every user.
      </p>
    </div>
  )
}
