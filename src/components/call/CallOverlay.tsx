import { useEffect, useRef } from 'react'
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  RefreshCcw,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react'
import { useCall } from '../../context/CallContext'
import { useApp } from '../../context/AppContext'
import { formatDuration } from '../../lib/utils'
import { Avatar } from '../common/Avatar'

export function CallOverlay() {
  const {
    call,
    localStream,
    remoteStream,
    remoteProfileName,
    acceptCall,
    rejectCall,
    endCall,
    toggleMute,
    toggleCamera,
    switchCamera,
    switchCallType,
  } = useCall()
  const { profilesById } = useApp()
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null)
  const localVideoRef = useRef<HTMLVideoElement | null>(null)
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null)

  const peer = call?.remoteUserId ? profilesById[call.remoteUserId] : null
  const name = remoteProfileName || peer?.display_name || peer?.email?.split('@')[0] || 'NarsiTalk user'

  useEffect(() => {
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remoteStream
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = remoteStream
  }, [remoteStream, call?.status, call?.callType])

  useEffect(() => {
    if (localVideoRef.current) localVideoRef.current.srcObject = localStream
  }, [localStream, call?.status, call?.callType])

  // Incoming ringtone (best effort, respects autoplay policies)
  useEffect(() => {
    if (call?.status !== 'incoming') return
    let ctx: AudioContext | null = null
    let timer: number | null = null
    try {
      ctx = new AudioContext()
      const beep = () => {
        if (!ctx || ctx.state !== 'running') return
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.value = 660
        gain.gain.setValueAtTime(0.0001, ctx.currentTime)
        gain.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.05)
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35)
        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.start()
        osc.stop(ctx.currentTime + 0.36)
      }
      void ctx.resume().then(() => {
        beep()
        timer = window.setInterval(beep, 1800)
      })
    } catch {
      // ignore audio autoplay restrictions
    }
    return () => {
      if (timer) window.clearInterval(timer)
      void ctx?.close()
    }
  }, [call?.status])

  if (!call) return null

  const isVideo = call.callType === 'video' && call.status === 'active'
  const showVideoRemote = isVideo && Boolean(remoteStream?.getVideoTracks().length)

  return (
    <div className="fixed inset-0 z-[90] flex flex-col bg-black/95 text-white backdrop-blur-xl animate-fade-in">
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {showVideoRemote ? (
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute left-1/2 top-1/3 h-96 w-96 -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet-700/25 blur-[120px]" />
        </div>
      )}

      {/* Header */}
      <div className="relative z-10 flex items-center justify-between px-5 py-5">
        <div className="flex items-center gap-2 rounded-full border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-violet-300">
          <Volume2 className="h-3.5 w-3.5" />
          <span>NarsiTalk {call.callType === 'video' ? 'Video' : 'Voice'} Call</span>
        </div>
        {call.status === 'active' && (
          <span className="rounded-full border border-white/10 bg-black/40 px-3 py-1.5 font-mono text-xs">
            {formatDuration(call.elapsed)}
          </span>
        )}
      </div>

      {/* Center */}
      <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-6">
        {showVideoRemote ? (
          <div className="absolute bottom-28 right-4 h-36 w-24 overflow-hidden rounded-2xl border-2 border-violet-400/60 bg-[#120F1A] shadow-2xl sm:bottom-32 sm:right-8 sm:h-48 sm:w-32">
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className={`h-full w-full object-cover ${call.cameraOn ? '' : 'opacity-0'}`}
            />
            {!call.cameraOn && (
              <div className="absolute inset-0 flex items-center justify-center bg-[#120F1A] text-xs text-zinc-400">
                ME
              </div>
            )}
          </div>
        ) : (
          <>
            <div
              className={`rounded-full ${call.status === 'incoming' || call.status === 'ringing' ? 'animate-pulse-ring' : ''}`}
            >
              <Avatar size="xl" profile={peer} className="scale-125" />
            </div>
            <h2 className="mt-8 text-2xl font-bold">{name}</h2>
            <p className="mt-2 text-sm text-violet-300">
              {call.status === 'incoming'
                ? `Incoming ${call.callType} call…`
                : call.status === 'ringing'
                  ? `Calling ${call.callType === 'video' ? 'with video' : ''}…`
                  : `${call.callType === 'video' ? 'Video' : 'Voice'} call in progress · ${formatDuration(call.elapsed)}`}
            </p>
            {localStream && call.status === 'active' && call.callType === 'video' && (
              <div className="mt-8 h-40 w-28 overflow-hidden rounded-2xl border-2 border-violet-400/60 bg-[#120F1A] shadow-2xl">
                <video ref={localVideoRef} autoPlay playsInline muted className="h-full w-full object-cover" />
              </div>
            )}
          </>
        )}
      </div>

      {/* Controls */}
      <div className="relative z-10 flex items-center justify-center gap-3 px-4 pb-8 pt-4 safe-bottom sm:gap-5">
        {call.status === 'incoming' ? (
          <>
            <button
              onClick={rejectCall}
              className="flex h-16 w-16 items-center justify-center rounded-full bg-rose-600 text-white shadow-xl transition hover:bg-rose-500"
              aria-label="Decline call"
            >
              <PhoneOff className="h-7 w-7" />
            </button>
            <button
              onClick={() => void acceptCall()}
              className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500 text-white shadow-xl transition hover:bg-emerald-400"
              aria-label="Accept call"
            >
              <Phone className="h-7 w-7" />
            </button>
          </>
        ) : call.status === 'ringing' ? (
          <button
            onClick={() => endCall()}
            className="flex h-16 w-16 items-center justify-center rounded-full bg-rose-600 text-white shadow-xl transition hover:bg-rose-500"
            aria-label="Cancel call"
          >
            <PhoneOff className="h-7 w-7" />
          </button>
        ) : (
          <>
            <CallControl
              label={call.muted ? 'Unmute' : 'Mute'}
              active={call.muted}
              onClick={toggleMute}
            >
              {call.muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </CallControl>
            <CallControl
              label={call.cameraOn ? 'Camera off' : 'Camera on'}
              active={!call.cameraOn}
              onClick={() => void toggleCamera()}
            >
              {call.cameraOn ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
            </CallControl>
            {call.callType === 'video' && (
              <CallControl label="Switch camera" onClick={() => void switchCamera()}>
                <RefreshCcw className="h-5 w-5" />
              </CallControl>
            )}
            <CallControl
              label={call.callType === 'audio' ? 'Switch to video' : 'Switch to voice'}
              onClick={() => void switchCallType()}
            >
              {call.callType === 'audio' ? <Video className="h-5 w-5" /> : <Phone className="h-5 w-5" />}
            </CallControl>
            <button
              onClick={() => endCall()}
              className="flex h-14 w-14 items-center justify-center rounded-full bg-rose-600 text-white shadow-xl transition hover:bg-rose-500"
              aria-label="End call"
            >
              <PhoneOff className="h-6 w-6" />
            </button>
          </>
        )}
      </div>
    </div>
  )
}

function CallControl({
  label,
  active = false,
  onClick,
  children,
}: {
  label: string
  active?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`flex h-14 w-14 flex-col items-center justify-center gap-0.5 rounded-full border transition ${
        active
          ? 'border-white/30 bg-white/25 text-white'
          : 'border-white/15 bg-white/10 text-white hover:bg-white/20'
      }`}
    >
      {children}
    </button>
  )
}
