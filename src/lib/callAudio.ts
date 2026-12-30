/**
 * Shared, unlockable Web Audio ringtone / ringback engine.
 * Unlocked on the first pointer/key gesture anywhere in the app so incoming
 * ringtones play reliably on mobile Chrome and desktop browsers.
 */
type RingMode = 'none' | 'incoming' | 'ringback'

let sharedCtx: AudioContext | null = null
let ringTimer: number | null = null
let vibrateTimer: number | null = null
let resumeTimer: number | null = null
let mode: RingMode = 'none'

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

/** Pleasant loud dual-tone double chime (E5+B5 -> G5+D6), repeating every 2s. */
function playIncomingPattern() {
  const ctx = getCtx()
  if (!ctx || ctx.state !== 'running' || mode !== 'incoming') return
  const now = ctx.currentTime + 0.01
  const bars = [
    { at: 0, freqs: [659.25, 987.77], gains: [0.32, 0.2], dur: 0.38 },
    { at: 0.48, freqs: [783.99, 1174.66], gains: [0.32, 0.2], dur: 0.42 },
  ]
  for (const bar of bars) {
    bar.freqs.forEach((freq, i) => {
      playTone(ctx, freq, now + bar.at, bar.dur, bar.gains[i], 'sine')
      playTone(ctx, freq * 2, now + bar.at, bar.dur, bar.gains[i] * 0.16, 'triangle')
    })
  }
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
  ringTimer = window.setInterval(run, nextMode === 'incoming' ? 2000 : 3000)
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
  try {
    navigator.vibrate?.(0)
  } catch {
    // ignore
  }
}
