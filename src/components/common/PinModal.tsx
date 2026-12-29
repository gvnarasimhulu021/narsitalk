import { useEffect, useRef, useState } from 'react'
import { Lock } from 'lucide-react'
import { Modal } from './Modal'

interface PinModalProps {
  open: boolean
  mode: 'set' | 'verify' | 'change'
  onClose: () => void
  onSubmit: (pin: string) => Promise<boolean>
}

export function PinModal({ open, mode, onClose, onSubmit }: PinModalProps) {
  const [digits, setDigits] = useState(['', '', '', ''])
  const [confirm, setConfirm] = useState(['', '', '', ''])
  const [stage, setStage] = useState<'first' | 'confirm'>('first')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const inputs = useRef<Array<HTMLInputElement | null>>([])
  const confirmInputs = useRef<Array<HTMLInputElement | null>>([])

  useEffect(() => {
    if (open) {
      setDigits(['', '', '', ''])
      setConfirm(['', '', '', ''])
      setStage('first')
      setError('')
      window.setTimeout(() => inputs.current[0]?.focus(), 80)
    }
  }, [open, mode])

  const handleDigit = (
    index: number,
    value: string,
    target: 'first' | 'confirm',
  ) => {
    const clean = value.replace(/\D/g, '').slice(-1)
    setError('')
    if (target === 'first') {
      const next = [...digits]
      next[index] = clean
      setDigits(next)
      if (clean && index < 3) inputs.current[index + 1]?.focus()
    } else {
      const next = [...confirm]
      next[index] = clean
      setConfirm(next)
      if (clean && index < 3) confirmInputs.current[index + 1]?.focus()
    }
  }

  const submit = async () => {
    const pin = digits.join('')
    if (pin.length !== 4) {
      setError('Enter all 4 digits')
      return
    }
    if (mode !== 'verify') {
      if (stage === 'first') {
        setStage('confirm')
        window.setTimeout(() => confirmInputs.current[0]?.focus(), 60)
        return
      }
      const confirmPin = confirm.join('')
      if (pin !== confirmPin) {
        setError('PINs do not match')
        setStage('first')
        setDigits(['', '', '', ''])
        setConfirm(['', '', '', ''])
        window.setTimeout(() => inputs.current[0]?.focus(), 60)
        return
      }
    }
    setBusy(true)
    const ok = await onSubmit(pin)
    setBusy(false)
    if (!ok) {
      setError(mode === 'verify' ? 'Incorrect PIN' : 'Could not save PIN')
      setDigits(['', '', '', ''])
      if (mode === 'verify') window.setTimeout(() => inputs.current[0]?.focus(), 60)
    }
  }

  const onKeyDown = (e: React.KeyboardEvent, index: number, target: 'first' | 'confirm') => {
    if (e.key === 'Backspace' && !target) return
    if (e.key === 'Backspace') {
      const arr = target === 'first' ? digits : confirm
      if (!arr[index] && index > 0) {
        if (target === 'first') inputs.current[index - 1]?.focus()
        else confirmInputs.current[index - 1]?.focus()
      }
    }
    if (e.key === 'Enter') void submit()
  }

  const title =
    mode === 'verify'
      ? 'Unlock Locked Chats'
      : mode === 'change'
        ? 'Change Chat Lock PIN'
        : 'Create Chat Lock PIN'
  const isConfirm = mode !== 'verify' && stage === 'confirm'
  const activeArray = isConfirm ? confirm : digits
  const activeRefs = isConfirm ? confirmInputs : inputs

  return (
    <Modal open={open} onClose={onClose} title={title} dismissible={mode !== 'verify'}>
      <div className="space-y-5 p-5">
        <div className="flex items-start gap-3 rounded-xl border border-purple-500/20 bg-purple-500/10 p-3 text-sm text-purple-200">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-violet-400" />
          <p>
            {mode === 'verify'
              ? 'Enter your 4-digit PIN to reveal locked conversations.'
              : 'Your 4-digit PIN is hashed and stored securely. You need it to open the Locked Chats folder.'}
          </p>
        </div>

        <div className="text-center">
          <p className="mb-3 text-xs uppercase tracking-widest text-zinc-400">
            {isConfirm ? 'Confirm your PIN' : '4-digit PIN'}
          </p>
          <div className="flex justify-center gap-2.5">
            {activeArray.map((d, i) => (
              <input
                key={`${isConfirm ? 'c' : 'f'}-${i}`}
                ref={(el) => {
                  activeRefs.current[i] = el
                }}
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={1}
                value={d}
                onChange={(e) => handleDigit(i, e.target.value, isConfirm ? 'confirm' : 'first')}
                onKeyDown={(e) => onKeyDown(e, i, isConfirm ? 'confirm' : 'first')}
                className="h-14 w-12 rounded-xl border border-[#3a2f52] bg-[#1a1526] text-center text-2xl font-bold text-white outline-none transition focus:border-violet-500 focus:ring-2 focus:ring-violet-500/30"
              />
            ))}
          </div>
        </div>

        {error && <p className="text-center text-sm text-rose-400">{error}</p>}

        <button
          onClick={() => void submit()}
          disabled={busy || activeArray.some((d) => !d)}
          className="w-full rounded-xl bg-gradient-purple py-3 text-sm font-semibold text-white transition hover:opacity-95 disabled:opacity-40"
        >
          {busy ? 'Please wait…' : isConfirm ? 'Save PIN' : mode === 'verify' ? 'Unlock' : 'Continue'}
        </button>
      </div>
    </Modal>
  )
}
