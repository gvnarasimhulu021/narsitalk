/**
 * Shared references to the global overlay's remote playback elements.
 * Lets ontrack / user gestures start playback immediately (autoplay policy),
 * and lets the speaker toggle route output without ever muting remote audio.
 */
import { unlockAudio } from './callAudio'

export type AudioOutputMode = 'earpiece' | 'speaker' | 'bluetooth'

export const remoteAudioEl: { current: HTMLAudioElement | null } = { current: null }
export const remoteVideoEl: { current: HTMLVideoElement | null } = { current: null }
export const localVideoEl: { current: HTMLVideoElement | null } = { current: null }

export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
}

/**
 * Laptop: default speaker. Mobile: voice calls default to earpiece, video calls to loudspeaker.
 */
export function defaultAudioOutputMode(callType: 'audio' | 'video'): AudioOutputMode {
  if (callType === 'video') return 'speaker'
  return isMobileDevice() ? 'earpiece' : 'speaker'
}

/** Back-compat helper used by older call-state code. */
export function defaultSpeakerOn(callType: 'audio' | 'video'): boolean {
  return defaultAudioOutputMode(callType) === 'speaker'
}

/** Plays remote audio/video. Returns false if the browser blocked autoplay. */
export async function playRemoteMedia(): Promise<boolean> {
  let allowed = true
  const audio = remoteAudioEl.current
  if (audio?.srcObject) {
    audio.muted = false
    // Never force volume to 0. Leave routing/level to applyAudioOutput.
    if (!Number.isFinite(audio.volume) || audio.volume <= 0) audio.volume = 1
    try {
      await audio.play()
    } catch {
      allowed = false
    }
  }
  const video = remoteVideoEl.current
  if (video?.srcObject) {
    video.muted = false
    try {
      await video.play()
    } catch {
      allowed = false
    }
  }
  return allowed
}

/** User-gesture fallback: unlock audio and retry playback. */
export async function enableRemoteAudio(): Promise<boolean> {
  unlockAudio()
  return playRemoteMedia()
}

function pickOutput(
  outputs: MediaDeviceInfo[],
  patterns: RegExp[],
): MediaDeviceInfo | undefined {
  return outputs.find((d) => patterns.some((re) => re.test(d.label)))
}

export async function detectBluetoothAudioOutput(): Promise<string | null> {
  if (!navigator.mediaDevices?.enumerateDevices) return null
  try {
    const devices = await navigator.mediaDevices.enumerateDevices()
    const outputs = devices.filter((d) => d.kind === 'audiooutput')
    const bt = pickOutput(outputs, [/bluetooth|buds|airpods|wireless|headset|earphone|hands-?free/i])
    return bt?.deviceId || null
  } catch {
    return null
  }
}

/**
 * Routes remote <audio> to earpiece / loudspeaker / bluetooth.
 * NEVER mutes remote audio and NEVER sets volume to 0.
 */
export async function applyAudioOutput(mode: AudioOutputMode, bluetoothDeviceId?: string | null) {
  const audio = remoteAudioEl.current
  const video = remoteVideoEl.current
  if (video) video.muted = false
  if (audio) {
    audio.muted = false
    audio.volume = mode === 'earpiece' ? 0.4 : 1.0
  }

  const sinkEl = audio as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null
  if (!sinkEl?.setSinkId || !navigator.mediaDevices?.enumerateDevices) return
  try {
    const devices = await navigator.mediaDevices.enumerateDevices()
    const outputs = devices.filter((d) => d.kind === 'audiooutput')

    if (mode === 'bluetooth' && bluetoothDeviceId) {
      await sinkEl.setSinkId(bluetoothDeviceId)
      sinkEl.volume = 1.0
    } else if (mode === 'speaker' || mode === 'bluetooth') {
      const speaker = pickOutput(outputs, [/speaker/i])
      await sinkEl.setSinkId(speaker?.deviceId || 'default')
      sinkEl.volume = 1.0
    } else {
      const earpiece = pickOutput(outputs, [/earpiece|handset|receiver|phone/i])
      if (earpiece) {
        await sinkEl.setSinkId(earpiece.deviceId)
      }
      // Soft audible fallback when browser can't switch to physical earpiece.
      sinkEl.volume = 0.4
    }
  } catch {
    // setSinkId unsupported/denied (Safari/iOS etc.) — volume fallback above still applies
  }

  // Ensure remote audio remains audible after sink changes.
  if (audio) {
    audio.muted = false
    audio.volume = mode === 'earpiece' ? 0.4 : 1.0
  }
}
