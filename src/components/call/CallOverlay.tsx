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
  VolumeX,
} from 'lucide-react'
import { useCall } from '../../context/CallContext'
import { useApp } from '../../context/AppContext'
import { formatDuration } from '../../lib/utils'
import { Avatar } from '../common/Avatar'

export function CallOverlay() {
  const {
    call,
    activeCall,
    callStatus,
    localStream,
    remoteStream,
    remoteProfileName,
    acceptCall,
    rejectCall,
    endCall,
    toggleMute,
    toggleSpeaker,
    toggleCamera,
    switchToVideo,
    switchCamera,
  } = useCall()
  const { profilesById } = useApp()
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null)
  const localVideoRef = useRef<HTMLVideoElement | null>(null)
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null)

  const peer = activeCall?.remoteUserId ? profilesById[activeCall.remoteUserId] : null
  const name =
    remoteProfileName || peer?.display_name || peer?.email?.split('@')[0] || 'NarsiTalk user'

  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStream
      remoteVideoRef.current.muted = !activeCall?.speakerOn
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = remoteStream
      remoteAudioRef.current.volume = activeCall?.speakerOn === false ? 0 : 1
    }
  }, [remoteStream, activeCall?.speakerOn, callStatus, activeCall?.callType])

  useEffect(() => {
    if (localVideoRef.current) localVideoRef.current.srcObject = localStream
  }, [localStream, callStatus, activeCall?.callType])

  // Ringing sound for incoming calls (stops as soon as status leaves 'ringing')
  useEffect(() => {
    if (callStatus !== 'ringing' || activeCall?.direction !== 'incoming') return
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
        gain.gain.exponentialRampToValueAtTime(0.09, ctx.currentTime + 0.05)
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
  }, [callStatus, activeCall?.direction])

  // Display immediately for calling / ringing / connected; hide only when idle
  if (
    !call ||
    !activeCall ||
    (callStatus !== 'calling' && callStatus !== 'ringing' && callStatus !== 'connected')
  ) {
    return null
  }

  const isIncoming = callStatus === 'ringing' && activeCall.direction === 'incoming'
  const isConnected = callStatus === 'connected'
  const showRemoteVideo =
    isConnected && activeCall.callType === 'video' && Boolean(remoteStream?.getVideoTracks().length)

  const statusText = isIncoming
    ? `Incoming ${activeCall.callType} call...`
    : callStatus !== 'connected'
      ? activeCall.status === 'ringing'
        ? 'Ringing...'
        : 'Calling...'
      : formatDuration(activeCall.elapsed)

  return (
    <div className="fixed inset-0 z-[9999] flex flex-col justify-between items-center p-8 bg-[#09090B] text-white animate-fade-in">
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {showRemoteVideo ? (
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

      {/* Top row */}
      <div className="relative z-10 flex w-full max-w-lg items-center justify-between">
        <span className="rounded-full border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-violet-300">
          NarsiTalk {activeCall.callType === 'video' ? 'Video' : 'Voice'} Call
        </span>
        {isConnected && (
          <span className="rounded-full border border-white/10 bg-black/40 px-3 py-1.5 font-mono text-xs">
            {statusText}
          </span>
        )}
      </div>

      {/* Avatar, name, status */}
      <div className="relative z-10 flex w-full flex-col items-center text-center">
        {showRemoteVideo ? (
          <div className="absolute bottom-4 right-4 h-36 w-24 overflow-hidden rounded-2xl border-2 border-violet-400/60 bg-[#120F1A] shadow-2xl sm:bottom-8 sm:right-8 sm:h-48 sm:w-32">
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className={`h-full w-full object-cover ${activeCall.cameraOn ? '' : 'opacity-0'}`}
            />
            {!activeCall.cameraOn && (
              <div className="absolute inset-0 flex items-center justify-center bg-[#120F1A] text-xs text-zinc-400">
                ME
              </div>
            )}
          </div>
        ) : (
          <>
            <div
              className={`rounded-full ${isIncoming || callStatus === 'calling' ? 'animate-pulse-ring' : ''}`}
            >
              <Avatar size="xl" profile={peer} className="scale-125" />
            </div>
            <h2 className="mt-8 text-2xl font-bold sm:text-3xl">{name}</h2>
            <p className="mt-2 text-sm text-violet-300">{statusText}</p>
            <p className="mt-1 truncate font-mono text-[10px] text-zinc-500" title={activeCall.callId}>
              Call ID: {activeCall.callId}
            </p>
            {isIncoming && <p className="mt-1 text-xs text-zinc-400">Ringing...</p>}
            {localStream && isConnected && activeCall.callType === 'video' && (
              <div className="mt-8 h-40 w-28 overflow-hidden rounded-2xl border-2 border-violet-400/60 bg-[#120F1A] shadow-2xl">
                <video
                  ref={localVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`h-full w-full object-cover ${activeCall.cameraOn ? '' : 'opacity-0'}`}
                />
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom control bar */}
      <div className="relative z-10 flex w-full max-w-xl flex-wrap items-center justify-center gap-3 safe-bottom sm:gap-4">
        {isIncoming ? (
          <>
            <button
              onClick={rejectCall}
              className="flex h-16 min-w-[140px] items-center justify-center gap-2 rounded-full bg-red-600 px-7 text-base font-semibold text-white shadow-xl transition hover:bg-red-500 active:scale-95"
              aria-label="Reject"
            >
              <PhoneOff className="h-6 w-6" /> Reject
            </button>
            <button
              onClick={() => void acceptCall()}
              className="flex h-16 min-w-[140px] items-center justify-center gap-2 rounded-full bg-green-600 px-7 text-base font-semibold text-white shadow-xl transition hover:bg-green-500 active:scale-95"
              aria-label="Answer"
            >
              <Phone className="h-6 w-6" /> Answer
            </button>
          </>
        ) : (
          <>
            <CallControl
              label={activeCall.speakerOn ? 'Speaker off' : 'Speaker on'}
              active={activeCall.speakerOn}
              onClick={toggleSpeaker}
            >
              {activeCall.speakerOn ? (
                <Volume2 className="h-5 w-5" />
              ) : (
                <VolumeX className="h-5 w-5" />
              )}
            </CallControl>

            {isConnected && (
              <>
                <CallControl
                  label={activeCall.muted ? 'Unmute mic' : 'Mute mic'}
                  active={activeCall.muted}
                  onClick={toggleMute}
                >
                  {activeCall.muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                </CallControl>

                {activeCall.callType === 'audio' ? (
                  <button
                    onClick={() => void switchToVideo()}
                    className="flex h-14 items-center gap-2 rounded-full border border-white/15 bg-white/10 px-5 text-sm font-medium text-white transition hover:bg-white/20"
                    aria-label="Switch to Video"
                  >
                    <Video className="h-5 w-5" /> Switch to Video
                  </button>
                ) : (
                  <>
                    <CallControl
                      label={activeCall.cameraOn ? 'Camera off' : 'Camera on'}
                      active={!activeCall.cameraOn}
                      onClick={() => void toggleCamera()}
                    >
                      {activeCall.cameraOn ? (
                        <Video className="h-5 w-5" />
                      ) : (
                        <VideoOff className="h-5 w-5" />
                      )}
                    </CallControl>
                    <CallControl label="Switch camera" onClick={() => void switchCamera()}>
                      <RefreshCcw className="h-5 w-5" />
                    </CallControl>
                  </>
                )}
              </>
            )}

            <button
              onClick={() => endCall()}
              className="flex h-16 min-w-[150px] items-center justify-center gap-2 rounded-full bg-red-600 px-7 text-base font-semibold text-white shadow-xl transition hover:bg-red-500 active:scale-95"
              aria-label={isConnected ? 'End Call' : 'Hang Up'}
            >
              <PhoneOff className="h-6 w-6" /> {isConnected ? 'End Call' : 'Hang Up'}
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
      className={`flex h-14 w-14 items-center justify-center rounded-full border transition ${
        active
          ? 'border-violet-400/60 bg-violet-500/35 text-white'
          : 'border-white/15 bg-white/10 text-white hover:bg-white/20'
      }`}
    >
      {children}
    </button>
  )
}
