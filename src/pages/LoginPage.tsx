import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Loader2, Mail, ShieldCheck, Sparkles } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { AppLogo } from '../components/common/AppLogo'
import { useAuth } from '../context/AuthContext'

export function LoginPage() {
  const { session } = useAuth()
  const [step, setStep] = useState<'email' | 'otp'>('email')
  const [email, setEmail] = useState('')
  const [digits, setDigits] = useState<string[]>(Array(6).fill(''))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [countdown, setCountdown] = useState(0)
  const inputs = useRef<Array<HTMLInputElement | null>>([])

  useEffect(() => {
    if (countdown <= 0) return
    const timer = window.setTimeout(() => setCountdown((c) => Math.max(0, c - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [countdown])

  useEffect(() => {
    if (step === 'otp') window.setTimeout(() => inputs.current[0]?.focus(), 100)
  }, [step])

  const sendOtp = async (target = email) => {
    if (busy || countdown > 0) return
    const clean = target.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setError('Enter a valid email address')
      return
    }
    setBusy(true)
    setError('')
    setInfo('')
    const { error: otpError } = await supabase.auth.signInWithOtp({
      email: clean,
      options: { shouldCreateUser: true, emailRedirectTo: window.location.origin },
    })
    setBusy(false)
    if (otpError) {
      setError(otpError.message)
      return
    }
    setEmail(clean)
    setDigits(Array(6).fill(''))
    setStep('otp')
    // Lock sending/resending for 60s so two codes are never requested back-to-back.
    setCountdown(60)
    setInfo(`We sent a 6-digit verification code to ${clean}`)
  }

  const verify = async (code: string) => {
    if (busy) return
    const cleanCode = code.trim()
    const cleanEmail = email.trim().toLowerCase()
    if (cleanCode.length !== 6) {
      setError('Enter all 6 digits')
      return
    }
    setBusy(true)
    setError('')
    const { error: verifyError } = await supabase.auth.verifyOtp({
      email: cleanEmail,
      token: cleanCode,
      type: 'email',
    })
    setBusy(false)
    if (verifyError) {
      setError(verifyError.message)
      setDigits(Array(6).fill(''))
      inputs.current[0]?.focus()
    }
  }

  const handleDigit = (index: number, value: string) => {
    const clean = value.replace(/\D/g, '')
    setError('')
    if (!clean) {
      const next = [...digits]
      next[index] = ''
      setDigits(next)
      return
    }
    const next = [...digits]
    // Support pasting 6 digits into the focused box
    if (clean.length > 1) {
      clean.slice(0, 6 - index).split('').forEach((d, offset) => {
        next[index + offset] = d
      })
      setDigits(next)
      const filled = next.join('')
      const last = Math.min(index + clean.length, 5)
      inputs.current[last]?.focus()
      if (filled.length === 6) void verify(filled)
      return
    }
    next[index] = clean
    setDigits(next)
    if (index < 5) inputs.current[index + 1]?.focus()
    if (next.every(Boolean)) void verify(next.join(''))
  }

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputs.current[index - 1]?.focus()
    }
  }

  return (
    <div className="relative flex min-h-full flex-col items-center justify-center overflow-hidden bg-app px-5 py-10">
      <div className="pointer-events-none absolute -top-32 left-1/2 h-96 w-96 -translate-x-1/2 rounded-full bg-violet-700/20 blur-[110px]" />
      <div className="pointer-events-none absolute -bottom-32 right-0 h-80 w-80 rounded-full bg-fuchsia-700/10 blur-[110px]" />

      <div className="relative w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <AppLogo size="lg" />
        </div>

        <div className="surface rounded-3xl border p-6 shadow-panel sm:p-8">
          {step === 'email' ? (
            <>
              <h1 className="text-2xl font-bold text-main">Welcome to NarsiTalk</h1>
              <p className="mt-1.5 text-sm text-muted">
                Simple, fast, private messaging. No password needed.
              </p>

              <form
                className="mt-6 space-y-4"
                onSubmit={(e) => {
                  e.preventDefault()
                  void sendOtp()
                }}
              >
                <div>
                  <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-muted">
                    Email address
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-violet-400" />
                    <input
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value)
                        setError('')
                      }}
                      placeholder="you@example.com"
                      className="surface-2 w-full rounded-xl border border-theme py-3.5 pl-10 pr-4 text-sm text-main outline-none transition placeholder:text-muted focus:border-violet-500 focus:ring-2 focus:ring-violet-500/25"
                      required
                    />
                  </div>
                </div>

                {error && <p className="text-sm text-rose-400">{error}</p>}

                <button
                  type="submit"
                  disabled={busy || countdown > 0}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-purple py-3.5 text-sm font-semibold text-white shadow-lg shadow-purple-900/30 transition hover:brightness-110 disabled:opacity-60"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                  {busy
                    ? 'Sending code…'
                    : countdown > 0
                      ? `Resend OTP in 0:${String(countdown).padStart(2, '0')}`
                      : 'Send verification code'}
                  {!busy && countdown <= 0 && <ArrowRight className="h-4 w-4" />}
                </button>
              </form>

              <div className="mt-6 flex items-center gap-2 border-t border-theme pt-5 text-xs text-muted">
                <ShieldCheck className="h-4 w-4 shrink-0 text-violet-400" />
                <span>End-to-end protected by Supabase Auth. Your PIN and messages stay private.</span>
              </div>
            </>
          ) : (
            <>
              <button
                onClick={() => {
                  setStep('email')
                  setError('')
                }}
                className="mb-4 flex items-center gap-1.5 text-xs font-medium text-violet-400 hover:text-violet-300"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Change email
              </button>
              <h1 className="text-2xl font-bold text-main">Verify your email</h1>
              <p className="mt-1.5 text-sm text-muted">{info}</p>

              <div className="mt-7 flex justify-between gap-2">
                {digits.map((d, i) => (
                  <input
                    key={i}
                    ref={(el) => {
                      inputs.current[i] = el
                    }}
                    type="text"
                    inputMode="numeric"
                    autoComplete={i === 0 ? 'one-time-code' : 'off'}
                    maxLength={6}
                    value={d}
                    onChange={(e) => handleDigit(i, e.target.value)}
                    onKeyDown={(e) => handleKeyDown(i, e)}
                    className="surface-2 h-14 w-full rounded-xl border border-theme text-center text-xl font-bold text-main outline-none transition focus:border-violet-500 focus:ring-2 focus:ring-violet-500/30"
                  />
                ))}
              </div>

              {error && <p className="mt-3 text-sm text-rose-400">{error}</p>}

              <button
                onClick={() => void verify(digits.join(''))}
                disabled={busy || digits.some((d) => !d)}
                className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-purple py-3.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {busy ? 'Verifying…' : 'Verify & continue'}
              </button>

              <div className="mt-5 text-center text-xs text-muted">
                <button
                  type="button"
                  onClick={() => void sendOtp()}
                  disabled={busy || countdown > 0}
                  className="font-semibold text-violet-400 hover:text-violet-300 disabled:cursor-not-allowed disabled:text-muted disabled:opacity-70"
                >
                  {countdown > 0
                    ? `Resend OTP in 0:${String(countdown).padStart(2, '0')}`
                    : "Didn't receive it? Resend OTP"}
                </button>
              </div>
            </>
          )}
        </div>

        <p className="mt-6 text-center text-xs text-muted">
          NarsiTalk · Simple, fast, private messaging.
          {session ? ` Signed in as ${session.user.email}` : ''}
        </p>
      </div>
    </div>
  )
}
