import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Camera, Loader2, LogOut, Shield, Star, Trash2, UserRound } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useApp } from '../../context/AppContext'
import { supabase } from '../../lib/supabase'
import { isDuplicateKeyError } from '../../lib/utils'
import { Avatar } from './Avatar'
import { Modal } from './Modal'
import { ToneSettings } from './ToneSettings'

interface ProfileModalProps {
  open: boolean
  onClose: () => void
  onGoStarred?: () => void
  onGoAdmin?: () => void
  isAdmin?: boolean
}

export function ProfileModal({ open, onClose, onGoStarred, onGoAdmin, isAdmin }: ProfileModalProps) {
  const { profile, updateProfile, signOut } = useAuth()
  const { uploadAvatar, isProfileIdentifierTaken, refreshChats, notify } = useApp()
  const navigate = useNavigate()

  const [display, setDisplay] = useState(profile?.display_name || '')
  const [phone, setPhone] = useState(profile?.phone || '')
  const [about, setAbout] = useState(profile?.about || '')
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteConfirmText, setDeleteConfirmText] = useState('')
  const [deleteError, setDeleteError] = useState('')
  const [deletingAccount, setDeletingAccount] = useState(false)
  const fileRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!open) {
      setDeleteOpen(false)
      setDeleteConfirmText('')
      setDeleteError('')
      return
    }
    setDisplay(profile?.display_name || '')
    setPhone(profile?.phone || '')
    setAbout(profile?.about || '')
    setError('')
  }, [open, profile?.display_name, profile?.phone, profile?.about])

  const handleAvatar = async (file?: File) => {
    if (!file || !file.type.startsWith('image/')) return
    setUploading(true)
    setError('')
    try {
      const path = await uploadAvatar(file)
      await updateProfile({ avatar_url: path })
      notify('Profile photo updated', 'success')
    } catch {
      setError('Could not upload profile photo')
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const save = async () => {
    const name = display.trim()
    if (name.length < 2) {
      setError('Display name must be at least 2 characters')
      return
    }
    const cleanedPhone = phone.trim() ? phone.trim().replace(/[^\d+]/g, '') : null
    setSaving(true)
    setError('')
    try {
      if (await isProfileIdentifierTaken({ email: profile?.email, phone: cleanedPhone })) {
        setError('This email/mobile number is already registered')
        return
      }
      await updateProfile({
        display_name: name,
        phone: cleanedPhone,
        about: about.trim() || null,
      })
      await refreshChats()
      notify('Profile saved', 'success')
      onClose()
    } catch (err) {
      setError(
        isDuplicateKeyError(err as { code?: string; message?: string } | null)
          ? 'This email/mobile number is already registered'
          : err instanceof Error
            ? err.message
            : 'Could not save profile',
      )
    } finally {
      setSaving(false)
    }
  }

  const deleteMyAccount = async () => {
    if (deleteConfirmText.trim() !== 'DELETE') {
      setDeleteError('Type DELETE to confirm account deletion')
      return
    }
    setDeletingAccount(true)
    setDeleteError('')
    try {
      const { error: rpcError } = await supabase.rpc('delete_own_account')
      if (rpcError) throw rpcError
      await supabase.auth.signOut()
      try {
        localStorage.clear()
      } catch {
        // ignore storage errors
      }
      onClose()
      navigate('/login', { replace: true })
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Could not delete your account')
    } finally {
      setDeletingAccount(false)
    }
  }

  return (
    <>
      <Modal
        open={open}
        onClose={() => {
          if (!deleteOpen) onClose()
        }}
        dismissible={!deleteOpen}
        title="Your profile"
      >
        <div className="flex max-h-[82vh] flex-col">
        <div className="scrollbar-thin flex-1 space-y-4 overflow-y-auto p-5">
          <div className="flex flex-col items-center">
            <div className="relative">
              <Avatar size="xl" profile={profile} />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                className="absolute bottom-0 right-0 flex h-9 w-9 items-center justify-center rounded-full bg-gradient-purple text-white shadow-lg"
                aria-label="Change profile photo"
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
            <p className="mt-3 text-xs text-muted">{profile?.email}</p>
          </div>

          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Display name</label>
              <div className="relative">
                <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-violet-400" />
                <input
                  value={display}
                  onChange={(e) => setDisplay(e.target.value)}
                  placeholder="Your name"
                  maxLength={40}
                  className="surface-2 w-full rounded-xl border border-theme py-2.5 pl-9 pr-3 text-sm text-main outline-none focus:border-violet-500"
                />
              </div>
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
                maxLength={100}
                className="surface-2 w-full rounded-xl border border-theme px-3 py-2.5 text-sm text-main outline-none focus:border-violet-500"
              />
            </div>
          </div>

          {error && <p className="text-xs text-rose-400">{error}</p>}

          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-purple py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {saving ? 'Saving…' : 'Save profile'}
          </button>

          <ToneSettings />

          {(onGoStarred || (isAdmin && onGoAdmin)) && (
            <div className="grid grid-cols-2 gap-2">
              {onGoStarred && (
                <button
                  type="button"
                  onClick={() => { onClose(); onGoStarred() }}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-theme surface-2 py-2 text-xs font-medium text-main hover-theme"
                >
                  <Star className="h-3.5 w-3.5 text-amber-400" /> Starred
                </button>
              )}
              {isAdmin && onGoAdmin && (
                <button
                  type="button"
                  onClick={() => { onClose(); onGoAdmin() }}
                  className="col-span-2 flex items-center justify-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-500/15 py-2 text-xs font-semibold text-violet-300 hover-theme"
                >
                  <Shield className="h-3.5 w-3.5" /> Admin dashboard
                </button>
              )}
            </div>
          )}
        </div>

        {/* Logout fixed inside the profile drawer */}
        <div className="border-t border-theme p-4">
          <button
            type="button"
            onClick={() => void signOut()}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 py-3 text-sm font-semibold text-rose-400 transition hover:bg-rose-500/20"
          >
            <LogOut className="h-4 w-4" /> Logout
          </button>
          <button
            type="button"
            onClick={() => {
              setDeleteConfirmText('')
              setDeleteError('')
              setDeleteOpen(true)
            }}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-500/20 py-2 text-xs font-medium text-rose-400/80 transition hover:bg-rose-500/10 hover:text-rose-400"
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete my account
          </button>
        </div>
        </div>
      </Modal>

      <Modal
        open={deleteOpen}
        onClose={() => {
          if (!deletingAccount) setDeleteOpen(false)
        }}
        dismissible={!deletingAccount}
        title="Delete my account"
      >
        <div className="space-y-4 p-5">
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs">
            <p className="font-semibold text-rose-400">
              This action is permanent and cannot be undone.
            </p>
            <p className="mt-1 leading-relaxed text-rose-300/80">
              Your profile, chats, messages, and media will be permanently deleted.
            </p>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-muted">
              Type <span className="font-mono font-bold text-rose-400">DELETE</span> to confirm
            </label>
            <input
              autoFocus
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="DELETE"
              disabled={deletingAccount}
              className="surface-2 w-full rounded-xl border border-theme px-3 py-2.5 text-sm text-main outline-none focus:border-rose-500 disabled:opacity-60"
            />
          </div>
          {deleteError && <p className="text-xs text-rose-400">{deleteError}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setDeleteOpen(false)}
              disabled={deletingAccount}
              className="flex-1 rounded-xl border border-theme surface py-2.5 text-sm text-muted disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void deleteMyAccount()}
              disabled={deletingAccount || deleteConfirmText.trim() !== 'DELETE'}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {deletingAccount ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              {deletingAccount ? 'Deleting…' : 'Delete account'}
            </button>
          </div>
        </div>
      </Modal>
    </>
  )
}
