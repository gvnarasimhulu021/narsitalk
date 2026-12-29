import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Ban,
  Camera,
  HardDrive,
  KeyRound,
  Loader2,
  LogOut,
  Moon,
  Shield,
  Sun,
  Trash2,
  UserRound,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useApp } from '../context/AppContext'
import { useTheme } from '../context/ThemeContext'
import { supabase } from '../lib/supabase'
import { displayName, formatBytes, isDuplicateKeyError, isPersonalNote, STORAGE_LIMIT_BYTES } from '../lib/utils'
import { Avatar } from '../components/common/Avatar'
import { Modal } from '../components/common/Modal'
import { PinModal } from '../components/common/PinModal'

interface BlockedEntry {
  blocked_id: string
  profiles: { id: string; display_name: string | null; email: string | null; avatar_url: string | null } | null
}

export function SettingsPage() {
  const { profile, updateProfile, isAdmin, signOut } = useAuth()
  const {
    summaries,
    uploadAvatar,
    setChatPin,
    unblockUser,
    getMyMediaUsage,
    deleteMyMedia,
    notify,
    refreshChats,
    isProfileIdentifierTaken,
  } = useApp()
  const { theme, toggleTheme } = useTheme()
  const navigate = useNavigate()

  const [display, setDisplay] = useState(profile?.display_name || '')
  const [about, setAbout] = useState(profile?.about || '')
  const [phone, setPhone] = useState(profile?.phone || '')
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [pinOpen, setPinOpen] = useState(false)
  const [blocked, setBlocked] = useState<BlockedEntry[]>([])
  const [usage, setUsage] = useState<Array<{ conversationId: string; bytes: number; count: number }>>([])
  const [storageLoading, setStorageLoading] = useState(true)
  const [deleteConfirm, setDeleteConfirm] = useState<{ conversationId?: string; olderThanDays?: number; label: string } | null>(null)
  const [deleting, setDeleting] = useState(false)
  const fileRef = useRef<HTMLInputElement | null>(null)

  const loadBlocked = async () => {
    if (!profile?.id) return
    const { data } = await supabase
      .from('blocked_users')
      .select('blocked_id, profiles!blocked_users_blocked_id_fkey(id, display_name, email, avatar_url)')
      .eq('blocker_id', profile.id)
    setBlocked((data as unknown as BlockedEntry[]) || [])
  }

  const loadStorage = async () => {
    setStorageLoading(true)
    const data = await getMyMediaUsage()
    setUsage(data)
    setStorageLoading(false)
  }

  useEffect(() => {
    void loadBlocked()
    void loadStorage()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id])

  const handleAvatar = async (file?: File) => {
    if (!file || !file.type.startsWith('image/')) return
    setUploading(true)
    try {
      const path = await uploadAvatar(file)
      await updateProfile({ avatar_url: path })
      notify('Profile photo updated', 'success')
    } catch {
      notify('Could not upload avatar', 'error')
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const saveProfile = async () => {
    const name = display.trim()
    if (name.length < 2) {
      notify('Display name must be at least 2 characters', 'error')
      return
    }
    setSaving(true)
    try {
      const cleanedPhone = phone.trim() ? phone.trim().replace(/[^\d+]/g, '') : null
      if (await isProfileIdentifierTaken({ email: profile?.email, phone: cleanedPhone })) {
        notify('This email/mobile number is already registered', 'error')
        return
      }
      await updateProfile({
        display_name: name,
        about: about.trim() || null,
        phone: cleanedPhone,
      })
      await refreshChats()
      notify('Profile saved', 'success')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save'
      notify(
        isDuplicateKeyError(err as { code?: string; message?: string } | null)
          ? 'This email/mobile number is already registered'
          : msg,
        'error',
      )
    } finally {
      setSaving(false)
    }
  }

  const handleBulkDelete = async () => {
    if (!deleteConfirm) return
    setDeleting(true)
    await deleteMyMedia(deleteConfirm.conversationId, deleteConfirm.olderThanDays)
    setDeleting(false)
    setDeleteConfirm(null)
    void loadStorage()
  }

  const totalBytes = usage.reduce((sum, u) => sum + u.bytes, 0)
  const percent = Math.min(100, (totalBytes / STORAGE_LIMIT_BYTES) * 100)
  const identifier = profile?.phone || profile?.email || ''

  return (
    <div className="flex h-full flex-col bg-app">
      <header className="surface flex items-center justify-between border-b px-3 py-3 sm:px-5">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/')}
            className="rounded-full p-2 text-muted hover-theme hover:text-main"
            aria-label="Back"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <h1 className="text-base font-semibold text-main">Settings</h1>
            <p className="text-[11px] text-muted">Profile, privacy & storage</p>
          </div>
        </div>
        {isAdmin && (
          <button
            onClick={() => navigate('/admin')}
            className="flex items-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-500/15 px-3 py-1.5 text-xs font-semibold text-violet-300"
          >
            <Shield className="h-3.5 w-3.5" /> Admin
          </button>
        )}
      </header>

      <div className="scrollbar-thin flex-1 overflow-y-auto p-3 sm:p-5">
        <div className="mx-auto max-w-2xl space-y-5">
          {/* Profile */}
          <section className="surface rounded-2xl border p-5">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-main">
              <UserRound className="h-4 w-4 text-violet-400" /> Profile
            </h2>
            <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start sm:gap-6">
              <div className="relative">
                <Avatar size="xl" profile={profile} />
                <button
                  onClick={() => fileRef.current?.click()}
                  disabled={uploading}
                  className="absolute bottom-0 right-0 flex h-9 w-9 items-center justify-center rounded-full bg-gradient-purple text-white shadow-lg"
                  aria-label="Change avatar"
                >
                  {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void handleAvatar(e.target.files?.[0])}
                />
              </div>
              <div className="w-full flex-1 space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">Display name</label>
                  <input
                    value={display}
                    onChange={(e) => setDisplay(e.target.value)}
                    className="surface-2 w-full rounded-xl border border-theme px-3 py-2.5 text-sm text-main outline-none focus:border-violet-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">Phone (unique)</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="surface-2 w-full rounded-xl border border-theme px-3 py-2.5 text-sm text-main outline-none focus:border-violet-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">About</label>
                  <input
                    value={about}
                    onChange={(e) => setAbout(e.target.value)}
                    placeholder="Available"
                    className="surface-2 w-full rounded-xl border border-theme px-3 py-2.5 text-sm text-main outline-none focus:border-violet-500"
                  />
                </div>
                <button
                  onClick={() => void saveProfile()}
                  disabled={saving}
                  className="rounded-xl bg-gradient-purple px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {saving ? 'Saving…' : 'Save profile'}
                </button>
              </div>
            </div>
            {identifier && (
              <button
                onClick={async () => {
                  const link = `${window.location.origin}/chat/${encodeURIComponent(identifier)}`
                  try {
                    await navigator.clipboard.writeText(link)
                    notify('Your direct chat link copied', 'success')
                  } catch {
                    notify(link, 'info')
                  }
                }}
                className="mt-4 w-full rounded-xl border border-theme surface-2 px-3 py-2.5 text-left text-xs text-violet-400 hover-theme"
              >
                Share your direct link: /chat/{identifier} (tap to copy)
              </button>
            )}
          </section>

          {/* Appearance & privacy */}
          <section className="surface space-y-2 rounded-2xl border p-5">
            <h2 className="mb-3 text-sm font-semibold text-main">Appearance & privacy</h2>
            <button
              onClick={toggleTheme}
              className="flex w-full items-center gap-3 rounded-xl border border-theme surface-2 px-3 py-3 text-left text-sm text-main hover-theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4 text-violet-400" /> : <Moon className="h-4 w-4 text-violet-400" />}
              <span className="flex-1">Theme</span>
              <span className="text-xs text-muted">{theme === 'dark' ? 'Dark (Black & Purple)' : 'Light'}</span>
            </button>
            <button
              onClick={() => setPinOpen(true)}
              className="flex w-full items-center gap-3 rounded-xl border border-theme surface-2 px-3 py-3 text-left text-sm text-main hover-theme"
            >
              <KeyRound className="h-4 w-4 text-violet-400" />
              <span className="flex-1">{profile?.chat_lock_pin_hash ? 'Change Chat Lock PIN' : 'Set 4-digit Chat Lock PIN'}</span>
            </button>
          </section>

          {/* Blocked users */}
          <section className="surface rounded-2xl border p-5">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-main">
              <Ban className="h-4 w-4 text-rose-400" /> Blocked users ({blocked.length})
            </h2>
            {blocked.length === 0 ? (
              <p className="text-xs text-muted">You haven&apos;t blocked anyone.</p>
            ) : (
              <div className="space-y-2">
                {blocked.map((b) => {
                  const p = b.profiles
                  return (
                    <div key={b.blocked_id} className="flex items-center gap-3 rounded-xl border border-theme surface-2 px-3 py-2">
                      <Avatar size="sm" profile={p} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-main">{displayName(p)}</p>
                        <p className="truncate text-[11px] text-muted">{p?.email}</p>
                      </div>
                      <button
                        onClick={async () => {
                          await unblockUser(b.blocked_id)
                          await loadBlocked()
                        }}
                        className="rounded-lg border border-theme px-2.5 py-1.5 text-xs font-semibold text-violet-400 hover-theme"
                      >
                        Unblock
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </section>

          {/* Manage storage */}
          <section className="surface rounded-2xl border p-5">
            <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-main">
              <HardDrive className="h-4 w-4 text-violet-400" /> Manage Storage
            </h2>
            <p className="text-xs text-muted">Media uploaded from your account</p>
            <div className="mt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-main">{formatBytes(totalBytes)} used</span>
                <span className="text-muted">of 1 GB free</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full surface-2">
                <div
                  className="h-full rounded-full bg-gradient-purple transition-all"
                  style={{ width: `${Math.max(percent, totalBytes > 0 ? 1 : 0)}%` }}
                />
              </div>
            </div>

            {storageLoading ? (
              <div className="mt-4 flex justify-center py-4">
                <Loader2 className="h-5 w-5 animate-spin text-violet-400" />
              </div>
            ) : usage.length ? (
              <div className="mt-4 space-y-2">
                {usage.map((entry) => {
                  const conv = summaries.find((s) => s.conversation.id === entry.conversationId) || null
                  return (
                    <div key={entry.conversationId} className="flex items-center gap-3 rounded-xl border border-theme surface-2 px-3 py-2.5">
                      <Avatar size="xs" profile={conv?.other} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-main">
                          {conv ? (isPersonalNote(conv) ? 'Personal Note' : displayName(conv.other)) : 'Chat'}
                        </p>
                        <p className="text-[10px] text-muted">
                          {entry.count} file{entry.count === 1 ? '' : 's'} · {formatBytes(entry.bytes)}
                        </p>
                      </div>
                      <button
                        onClick={() =>
                          setDeleteConfirm({
                            conversationId: entry.conversationId,
                            label: `all media in this chat (${formatBytes(entry.bytes)})`,
                          })
                        }
                        className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-500/10"
                        title="Delete chat media"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )
                })}
              </div>
            ) : (
              <p className="mt-4 text-xs text-muted">No media stored yet.</p>
            )}

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                onClick={() => setDeleteConfirm({ olderThanDays: 30, label: 'media older than 30 days' })}
                disabled={totalBytes === 0}
                className="rounded-xl border border-theme surface-2 px-3 py-2 text-xs font-semibold text-main hover-theme disabled:opacity-40"
              >
                Delete media older than 30 days
              </button>
              <button
                onClick={() => setDeleteConfirm({ label: 'all uploaded media' })}
                disabled={totalBytes === 0}
                className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-400 hover:bg-rose-500/20 disabled:opacity-40"
              >
                Delete all my media
              </button>
            </div>
          </section>

          <button
            onClick={() => void signOut()}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 py-3 text-sm font-semibold text-rose-400 transition hover:bg-rose-500/20"
          >
            <LogOut className="h-4 w-4" /> Log out
          </button>
        </div>
      </div>

      <PinModal
        open={pinOpen}
        mode={profile?.chat_lock_pin_hash ? 'change' : 'set'}
        onClose={() => setPinOpen(false)}
        onSubmit={async (pin) => {
          await setChatPin(pin)
          return true
        }}
      />

      <Modal open={Boolean(deleteConfirm)} onClose={() => setDeleteConfirm(null)} title="Delete media">
        <div className="space-y-4 p-5">
          <p className="text-sm text-main">
            Permanently delete {deleteConfirm?.label} from NarsiTalk storage? Messages will remain,
            but attached files cannot be recovered.
          </p>
          <div className="flex gap-2">
            <button onClick={() => setDeleteConfirm(null)} className="flex-1 rounded-xl border border-theme surface py-2.5 text-sm text-muted">
              Cancel
            </button>
            <button
              onClick={() => void handleBulkDelete()}
              disabled={deleting}
              className="flex-1 rounded-xl bg-rose-600 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {deleting ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
