import { useRef, useState } from 'react'
import { Camera, Loader2, UserRound } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useApp } from '../context/AppContext'
import { isDuplicateKeyError } from '../lib/utils'
import { Avatar } from '../components/common/Avatar'
import { AppLogo } from '../components/common/AppLogo'

export function OnboardingPage() {
  const { profile, updateProfile, signOut } = useAuth()
  const { uploadAvatar, isProfileIdentifierTaken } = useApp()
  const [displayName, setDisplayName] = useState(profile?.display_name || '')
  const [phone, setPhone] = useState(profile?.phone || '')
  const [about, setAbout] = useState(profile?.about || '')
  const [avatarPath, setAvatarPath] = useState<string | null>(profile?.avatar_url || null)
  const [preview, setPreview] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement | null>(null)

  const onAvatarChange = async (file?: File) => {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Please choose an image')
      return
    }
    setError('')
    setPreview(URL.createObjectURL(file))
    try {
      setBusy(true)
      const path = await uploadAvatar(file)
      setAvatarPath(path)
    } catch {
      setError('Avatar upload failed — you can retry')
      setPreview(null)
    } finally {
      setBusy(false)
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const name = displayName.trim()
    if (name.length < 2) {
      setError('Please enter your display name (at least 2 characters)')
      return
    }
    const cleanedPhone = phone.trim() ? phone.trim().replace(/[^\d+]/g, '') : null
    setBusy(true)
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
        avatar_url: avatarPath,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save profile'
      setError(
        isDuplicateKeyError(err as { code?: string; message?: string } | null)
          ? 'This email/mobile number is already registered'
          : msg,
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-full items-center justify-center bg-app px-5 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center">
          <AppLogo />
        </div>
        <form onSubmit={(e) => void submit(e)} className="surface rounded-3xl border p-6 shadow-panel sm:p-8">
          <h1 className="text-2xl font-bold text-main">Set up your profile</h1>
          <p className="mt-1 text-sm text-muted">
            Let people recognize you on NarsiTalk.
          </p>

          <div className="my-7 flex flex-col items-center">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="group relative rounded-full"
              aria-label="Upload avatar"
            >
              <Avatar
                size="xl"
                profile={{ id: 'me', avatar_url: preview || avatarPath, display_name: displayName }}
              />
              <span className="absolute bottom-0 right-0 flex h-9 w-9 items-center justify-center rounded-full bg-gradient-purple text-white shadow-lg transition group-hover:scale-105">
                <Camera className="h-4 w-4" />
              </span>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void onAvatarChange(e.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="mt-3 text-xs font-semibold text-violet-400 hover:text-violet-300"
            >
              {avatarPath ? 'Change photo' : 'Add profile photo'}
            </button>
          </div>

          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-muted">
                Display name *
              </label>
              <div className="relative">
                <UserRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-violet-400" />
                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Your name"
                  maxLength={40}
                  required
                  className="surface-2 w-full rounded-xl border border-theme py-3 pl-10 pr-4 text-sm text-main outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/25"
                />
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-muted">
                Phone <span className="normal-case">(optional, for /chat links)</span>
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="surface-2 w-full rounded-xl border border-theme px-4 py-3 text-sm text-main outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/25"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-muted">
                About
              </label>
              <input
                value={about}
                onChange={(e) => setAbout(e.target.value)}
                placeholder="Available"
                maxLength={100}
                className="surface-2 w-full rounded-xl border border-theme px-4 py-3 text-sm text-main outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/25"
              />
            </div>
          </div>

          {error && <p className="mt-3 text-sm text-rose-400">{error}</p>}

          <button
            type="submit"
            disabled={busy}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-purple py-3.5 text-sm font-semibold text-white shadow-lg transition hover:brightness-110 disabled:opacity-50"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {busy ? 'Saving…' : 'Start messaging'}
          </button>

          <button
            type="button"
            onClick={() => void signOut()}
            className="mt-3 w-full py-2 text-xs text-muted hover:text-main"
          >
            Sign out
          </button>
        </form>
      </div>
    </div>
  )
}
