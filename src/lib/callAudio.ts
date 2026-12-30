/**
 * Shared, unlockable Web Audio ringtone / ringback engine.
 * Unlocked on the first pointer/key gesture anywhere in the app so incoming
 * ringtones play reliably on mobile Chrome and desktop browsers.
 * Supports built-in synthesized tones and custom/admin audio URLs.
 */
import { DEFAULT_NOTIFICATION_TONE, DEFAULT_RINGTONE, isToneUrl } from './tones'

type RingMode = 'none' | 'incoming' | 'ringback'

interface ToneBar {
  at: number
  dur: number
  freqs: number[]
  gains: number[]
  wave?: OscillatorType
}

interface TonePattern {
  interval: number
  bars: ToneBar[]
}

const TONE_PATTERNS: Record<string, TonePattern> = {
  'builtin:classic': {
    interval: 2000,
    bars: [
      { at: 0, dur: 0.38, freqs: [659.25, 987.77], gains: [0.32, 0.2] },
      { at: 0.48, dur: 0.42, freqs: [783.99, 1174.66], gains: [0.32, 0.2] },
    ],
  },
  'builtin:bright': {
    interval: 1800,
    bars: [
      { at: 0, dur: 0.16, freqs: [880, 1318.51], gains: [0.28, 0.14], wave: 'triangle' },
      { at: 0.2, dur: 0.16, freqs: [987.77, 1479.98], gains: [0.28, 0.14], wave: 'triangle' },
      { at: 0.4, dur: 0.3, freqs: [1174.66, 1760], gains: [0.3, 0.15], wave: 'triangle' },
    ],
  },
  'builtin:gentle': {
    interval: 2600,
    bars: [
      { at: 0, dur: 0.7, freqs: [523.25, 659.25], gains: [0.22, 0.14] },
      { at: 0.75, dur: 0.9, freqs: [587.33, 783.99], gains: [0.2, 0.12] },
    ],
  },
  'builtin:urgent': {
    interval: 1600,
    bars: [
      { at: 0, dur: 0.22, freqs: [740, 1108.73], gains: [0.34, 0.18], wave: 'square' },
      { at: 0.28, dur: 0.22, freqs: [740, 1108.73], gains: [0.34, 0.18], wave: 'square' },
      { at: 0.62, dur: 0.28, freqs: [880, 1318.51], gains: [0.34, 0.18], wave: 'square' },
    ],
  },
  'builtin:soft-chime': {
    interval: 1000,
    bars: [{ at: 0, dur: 0.26, freqs: [783.99, 1046.5], gains: [0.16, 0.1] }],
  },
  'builtin:pop': {
    interval: 1000,
    bars: [
      { at: 0, dur: 0.09, freqs: [659.25], gains: [0.2], wave: 'triangle' },
      { at: 0.11, dur: 0.14, freqs: [987.77], gains: [0.18], wave: 'triangle' },
    ],
  },
  'builtin:sparkle': {
    interval: 1000,
    bars: [
      { at: 0, dur: 0.12, freqs: [1046.5], gains: [0.16] },
      { at: 0.12, dur: 0.12, freqs: [1318.51], gains: [0.14] },
      { at: 0.24, dur: 0.2, freqs: [1567.98], gains: [0.13] },
    ],
  },
}

let sharedCtx: AudioContext | null = null
let ringTimer: number | null = null
let vibrateTimer: number | null = null
let resumeTimer: number | null = null
let mode: RingMode = 'none'
let incomingTone = DEFAULT_RINGTONE
let customAudio: HTMLAudioElement | null = null

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  if (!sharedCtx || sharedCtx.state === 'closed') sharedCtx = new Ctor()
  return sharedCtx
}

/** Call inside a user gesture (first tap/click anywhere, Answer, Call). */
export function unlockAudio() {
  const ctx = getCtx()
  if (!ctx) return
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined)
  try {
    // Silent micro-tone fully unlocks iOS / Android Chrome audio output
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    gain.gain.value = 0.0001
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.03)
  } catch {
    // ignore
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  at: number,
  duration: number,
  peak: number,
  type: OscillatorType = 'sine',
) {
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = type
  osc.frequency.value = freq
  gain.gain.setValueAtTime(0.0001, at)
  gain.gain.exponentialRampToValueAtTime(peak, at + 0.025)
  gain.gain.setValueAtTime(peak, at + Math.max(0.03, duration - 0.06))
  gain.gain.exponentialRampToValueAtTime(0.0001, at + duration)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(at)
  osc.stop(at + duration + 0.02)
}

function playPattern(ctx: AudioContext, pattern: TonePattern, at: number) {
  for (const bar of pattern.bars) {
    bar.freqs.forEach((freq, i) => {
      playTone(ctx, freq, at + bar.at, bar.dur, bar.gains[i] ?? 0.2, bar.wave || 'sine')
      if (!bar.wave) {
        playTone(ctx, freq * 2, at + bar.at, bar.dur, (bar.gains[i] ?? 0.2) * 0.16, 'triangle')
      }
    })
  }
}

function playCustomUrl(url: string, loop: boolean): HTMLAudioElement | null {
  try {
    const audio = new Audio(url)
    audio.loop = loop
    audio.volume = loop ? 0.9 : 0.7
    void audio.play().catch(() => undefined)
    return audio
  } catch {
    return null
  }
}

/** Select the resolved admin/user ringtone for incoming calls. */
export function setIncomingToneSource(choice: string | null | undefined) {
  incomingTone = choice || DEFAULT_RINGTONE
}

/** Pleasant built-in or custom ringtone, repeating while the phone rings. */
function playIncomingPattern() {
  if (mode !== 'incoming') return
  if (isToneUrl(incomingTone)) {
    if (!customAudio || customAudio.paused) {
      customAudio = playCustomUrl(incomingTone, true)
    }
    return
  }
  const ctx = getCtx()
  if (!ctx || ctx.state !== 'running') return
  const pattern = TONE_PATTERNS[incomingTone] || TONE_PATTERNS[DEFAULT_RINGTONE]
  playPattern(ctx, pattern, ctx.currentTime + 0.01)
}

/** Subtle soft ringback cadence for the caller while the receiver is ringing. */
function playRingbackPattern() {
  const ctx = getCtx()
  if (!ctx || ctx.state !== 'running' || mode !== 'ringback') return
  const now = ctx.currentTime + 0.01
  playTone(ctx, 440, now, 0.8, 0.09, 'sine')
  playTone(ctx, 480, now, 0.8, 0.07, 'sine')
}

export function startRingtone(nextMode: 'incoming' | 'ringback') {
  stopRingtone()
  mode = nextMode
  unlockAudio()
  const run = () => {
    if (mode === 'incoming') playIncomingPattern()
    else if (mode === 'ringback') playRingbackPattern()
  }
  run()
  const interval =
    nextMode === 'incoming'
      ? isToneUrl(incomingTone)
        ? 4000
        : (TONE_PATTERNS[incomingTone] || TONE_PATTERNS[DEFAULT_RINGTONE]).interval
      : 3000
  ringTimer = window.setInterval(run, interval)
  if (nextMode === 'incoming') {
    const vibrate = () => {
      try {
        navigator.vibrate?.([400, 200, 400])
      } catch {
        // ignore
      }
    }
    vibrate()
    vibrateTimer = window.setInterval(vibrate, 2000)
  }
  // Retry if the browser deferred AudioContext.resume() until a user gesture
  resumeTimer = window.setInterval(() => {
    const ctx = getCtx()
    if (ctx?.state === 'running') {
      run()
      if (resumeTimer) window.clearInterval(resumeTimer)
      resumeTimer = null
    }
  }, 700)
}

/** Play the resolved message notification tone once (app open). */
export function playMessageTone(choice: string | null | undefined) {
  const tone = choice || DEFAULT_NOTIFICATION_TONE
  if (isToneUrl(tone)) {
    playCustomUrl(tone, false)
    return
  }
  unlockAudio()
  const pattern = TONE_PATTERNS[tone] || TONE_PATTERNS[DEFAULT_NOTIFICATION_TONE]
  const ctx = getCtx()
  if (!ctx) return
  if (ctx.state === 'running') {
    playPattern(ctx, pattern, ctx.currentTime + 0.01)
  } else {
    void ctx
      .resume()
      .then(() => playPattern(ctx, pattern, ctx.currentTime + 0.01))
      .catch(() => undefined)
  }
}

export function stopRingtone() {
  mode = 'none'
  if (ringTimer) {
    window.clearInterval(ringTimer)
    ringTimer = null
  }
  if (vibrateTimer) {
    window.clearInterval(vibrateTimer)
    vibrateTimer = null
  }
  if (resumeTimer) {
    window.clearInterval(resumeTimer)
    resumeTimer = null
  }
  if (customAudio) {
    customAudio.pause()
    customAudio.currentTime = 0
    customAudio = null
  }
  try {
    navigator.vibrate?.(0)
  } catch {
    // ignore
  }
}
