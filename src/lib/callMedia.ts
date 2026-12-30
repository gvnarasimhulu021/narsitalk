/**
 * Shared references to the global overlay's remote playback elements.
 * Lets ontrack / user gestures start playback immediately (autoplay policy),
 * and lets the speaker toggle route output without ever muting remote audio.
 */
import { unlockAudio } from './callAudio'

export const remoteAudioEl: { current: HTMLAudioElement | null } = { current: null }
export const remoteVideoEl: { current: HTMLVideoElement | null } = { current: null }

export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
}

/**
 * Laptop: default speaker ON (normal output).
 * Mobile: voice calls default to earpiece (speaker OFF), video calls to loudspeaker ON.
 */
export function defaultSpeakerOn(callType: 'audio' | 'video'): boolean {
  if (callType === 'video') return true
  return !isMobileDevice()
}

/** Plays remote audio/video. Returns false if the browser blocked autoplay. */
export async function playRemoteMedia(): Promise<boolean> {
  let allowed = true
  const audio = remoteAudioEl.current
  if (audio?.srcObject) {
    audio.muted = false
    // Never set volume to 0. Leave routing/level to applySpeakerOutput.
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

/**
 * Earpiece vs loudspeaker routing for the remote <audio> element.
 * NEVER mutes remote audio and NEVER sets volume to 0.
 */
export async function applySpeakerOutput(speakerOn: boolean) {
  const audio = remoteAudioEl.current
  const video = remoteVideoEl.current
  if (video) video.muted = false
  if (audio) {
    audio.muted = false
    // Soft level for mobile earpiece default; full level for loudspeaker.
    audio.volume = speakerOn ? 1.0 : 0.4
  }

  const sinkEl = audio as
    | (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> })
    | null
  if (!sinkEl?.setSinkId || !navigator.mediaDevices?.enumerateDevices) return
  try {
    const devices = await navigator.mediaDevices.enumerateDevices()
    const outputs = devices.filter((d) => d.kind === 'audiooutput')

    if (speakerOn) {
      const speaker = outputs.find((d) => /speaker/i.test(d.label))
      await sinkEl.setSinkId(speaker?.deviceId || 'default')
      if (sinkEl) sinkEl.volume = 1.0
    } else {
      const earpiece = outputs.find((d) => /earpiece|handset|receiver|phone/i.test(d.label))
      if (earpiece) {
        await sinkEl.setSinkId(earpiece.deviceId)
      }
      // Keep soft audible volume even when browser can't switch to a physical earpiece.
      sinkEl.volume = 0.4
    }
  } catch {
    // setSinkId unsupported/denied (Safari/iOS etc.) — volume fallback above still applies
  }

  // Ensure remote audio remains audible after sink changes
  if (audio) {
    audio.muted = false
    audio.volume = speakerOn ? 1.0 : 0.4
  }
}
