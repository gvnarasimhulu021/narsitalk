export type ToneKind = 'ringtone' | 'notification'

export interface ToneOption {
  id: string
  label: string
}

export const DEFAULT_RINGTONE = 'builtin:classic'
export const DEFAULT_NOTIFICATION_TONE = 'builtin:soft-chime'

export const BUILT_IN_RINGTONES: ToneOption[] = [
  { id: 'builtin:classic', label: 'Classic NarsiTalk Chime' },
  { id: 'builtin:bright', label: 'Bright Pulse' },
  { id: 'builtin:gentle', label: 'Gentle Bell' },
  { id: 'builtin:urgent', label: 'Urgent Double Ring' },
]

export const BUILT_IN_NOTIFICATION_TONES: ToneOption[] = [
  { id: 'builtin:soft-chime', label: 'Soft Chime' },
  { id: 'builtin:pop', label: 'Message Pop' },
  { id: 'builtin:sparkle', label: 'Sparkle' },
]

export const TONE_STORAGE_KEYS: Record<ToneKind, string> = {
  ringtone: 'narsitalk:user-ringtone',
  notification: 'narsitalk:user-notification-tone',
}

export const TONES_BUCKET = 'tones'

export function isToneUrl(value: string | null | undefined): boolean {
  return /^(https?:\/\/|data:audio\/)/i.test(value?.trim() || '')
}

export function normalizeTone(value: string | null | undefined, fallback: string): string {
  const trimmed = value?.trim() || ''
  if (!trimmed || trimmed === 'default') return fallback
  if (trimmed.startsWith('builtin:') || isToneUrl(trimmed)) return trimmed
  return fallback
}

export function toneLabel(value: string): string {
  const builtIn = [...BUILT_IN_RINGTONES, ...BUILT_IN_NOTIFICATION_TONES].find(
    (t) => t.id === value,
  )
  if (builtIn) return builtIn.label
  if (isToneUrl(value)) return 'Custom audio'
  return 'Default (Admin)'
}

export function readUserTone(kind: ToneKind): string {
  try {
    return localStorage.getItem(TONE_STORAGE_KEYS[kind]) || 'default'
  } catch {
    return 'default'
  }
}

export function writeUserTone(kind: ToneKind, value: string): boolean {
  try {
    localStorage.setItem(TONE_STORAGE_KEYS[kind], value)
    return true
  } catch {
    return false
  }
}

export function clearUserTones(): void {
  try {
    localStorage.removeItem(TONE_STORAGE_KEYS.ringtone)
    localStorage.removeItem(TONE_STORAGE_KEYS.notification)
  } catch {
    // ignore
  }
}

/** Validate an mp3/wav/ogg file and return a base64 data URL for localStorage. */
export async function readAudioFileAsDataUrl(file: File, maxBytes = 1_500_000): Promise<string> {
  const ext = file.name.split('.').pop()?.toLowerCase() || ''
  const allowed = ['mp3', 'wav', 'ogg']
  const mime = (file.type || '').toLowerCase()
  if (!allowed.includes(ext) && !/audio\/(mpeg|mp3|wav|ogg|x-wav|wave)/.test(mime)) {
    throw new Error('Please choose an MP3, WAV, or OGG audio file')
  }
  if (file.size > maxBytes) {
    throw new Error('Tone file must be smaller than 1.5 MB')
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Could not read the audio file'))
    reader.readAsDataURL(file)
  })
}

export function toneFileExtension(file: File): string {
  const ext = file.name.split('.').pop()?.toLowerCase() || ''
  return ['mp3', 'wav', 'ogg'].includes(ext) ? ext : 'mp3'
}

export function getTonePublicUrl(path: string): string {
  if (isToneUrl(path)) return path
  return `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/public/${TONES_BUCKET}/${path.replace(/^\/+/, '')}`
}
