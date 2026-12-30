/**
 * Shared references to the global overlay's remote playback elements.
 * Lets ontrack / user gestures start playback immediately (autoplay policy),
 * and lets the speaker toggle route output without ever muting remote audio.
 */
import { unlockAudio } from './callAudio'

export const remoteAudioEl: { current: HTMLAudioElement | null } = { current: null }
export const remoteVideoEl: { current: HTMLVideoElement | null } = { current: null }

/** Plays remote audio/video. Returns false if the browser blocked autoplay. */
export async function playRemoteMedia(): Promise<boolean> {
  let allowed = true
  const audio = remoteAudioEl.current
  if (audio?.srcObject) {
    audio.muted = false
    audio.volume = 1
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
 * Best-effort loudspeaker / earpiece output selection.
 * Remote audio is NEVER muted here — the speaker toggle only picks an output
 * sink where the browser exposes one, and keeps volume at 1.0.
 */
export async function applySpeakerOutput(speakerOn: boolean) {
  const targets = [remoteAudioEl.current, remoteVideoEl.current].filter(
    (el): el is HTMLAudioElement | HTMLVideoElement => Boolean(el),
  )
  for (const el of targets) {
    el.muted = false
    el.volume = 1
  }
  const anyEl = targets[0] as
    | (HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> })
    | undefined
  if (!anyEl?.setSinkId) return
  try {
    const devices = await navigator.mediaDevices?.enumerateDevices?.()
    const outputs = devices?.filter((d) => d.kind === 'audiooutput') || []
    const wanted = speakerOn
      ? outputs.find((d) => /speaker|loudspeaker/i.test(d.label))
      : outputs.find((d) => /earpiece|receiver|handset/i.test(d.label))
    await anyEl.setSinkId(wanted?.deviceId || 'default')
  } catch {
    // setSinkId is unsupported or denied; default output remains audible
  }
}
