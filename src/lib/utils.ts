export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}

export function initials(name: string | null | undefined, email?: string | null): string {
  const source = (name || email || '?').trim()
  const words = source.split(/[\s._@-]+/).filter(Boolean)
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase()
  return source.slice(0, 2).toUpperCase()
}

export function displayName(profile: Pick<ProfileLike, 'display_name' | 'email'> | null | undefined): string {
  if (!profile) return 'Unknown user'
  if (profile.display_name?.trim()) return profile.display_name.trim()
  return profile.email?.split('@')[0] || 'NarsiTalk user'
}

/** A conversation with only the current user as a member is a Personal Note. */
export function isPersonalNote(summary: { memberCount: number }): boolean {
  return summary.memberCount <= 1
}

export function isDuplicateKeyError(error: { code?: string; message?: string } | null | undefined): boolean {
  return error?.code === '23505' || /duplicate key|already exists|unique constraint/i.test(error?.message || '')
}

interface ProfileLike {
  display_name: string | null
  email: string | null
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export function formatListTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  const sameDay = d.toDateString() === now.toDateString()
  if (sameDay) return formatTime(iso)
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday'
  if (now.getTime() - d.getTime() < 7 * 86400000) return d.toLocaleDateString([], { weekday: 'short' })
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

export function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return `${(bytes / Math.pow(1024, i)).toFixed(i >= 2 ? 2 : 0)} ${units[i]}`
}

export function formatLastSeen(iso: string | null | undefined, isOnline: boolean): string {
  if (isOnline) return 'online'
  if (!iso) return 'last seen recently'
  const diff = Date.now() - new Date(iso).getTime()
  if (diff < 60000) return 'last seen just now'
  if (diff < 3600000) return `last seen ${Math.floor(diff / 60000)} min ago`
  if (diff < 86400000) return `last seen ${Math.floor(diff / 3600000)} hr ago`
  return `last seen ${new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' })}`
}

export function normalizePhone(input: string): string {
  return input.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '')
}

export function digitsOnly(input: string): string {
  return input.replace(/\D/g, '')
}

export function isExpired(message: { expires_at: string | null }): boolean {
  if (!message.expires_at) return false
  return new Date(message.expires_at).getTime() <= Date.now()
}

export interface GeoPoint {
  lat: number
  lng: number
  accuracy?: number
}

export function parseGeo(body: string): GeoPoint | null {
  if (!body?.startsWith('geo:')) return null
  const parts = body.slice(4).split(',')
  const lat = Number(parts[0])
  const lng = Number(parts[1])
  const accuracy = parts[2] ? Number(parts[2]) : undefined
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return { lat, lng, accuracy }
}

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '🙏']

export const DISAPPEAR_OPTIONS = [
  { label: 'Off', value: null },
  { label: '24 Hours', value: 86400 },
  { label: '7 Days', value: 604800 },
  { label: '90 Days', value: 7776000 },
] as const

export const REPORT_REASONS = [
  'Spam or scam',
  'Harassment or bullying',
  'Inappropriate content',
  'Fake account / impersonation',
  'Abusive messages',
  'Other',
]

export const STORAGE_LIMIT_BYTES = 1024 * 1024 * 1024 // 1 GB
