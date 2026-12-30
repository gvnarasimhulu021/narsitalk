import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Bluetooth,
  Check,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  RefreshCcw,
  Speaker,
  Video,
  VideoOff,
  Volume1,
  Volume2,
} from 'lucide-react'
import { useCall } from '../../context/CallContext'
import { useApp } from '../../context/AppContext'
import {
  applyAudioOutput,
  enableRemoteAudio,
  localVideoEl,
  playRemoteMedia,
  remoteAudioEl,
  remoteVideoEl,
} from '../../lib/callMedia'
import { startRingtone, stopRingtone, unlockAudio } from '../../lib/callAudio'
import { formatDuration } from '../../lib/utils'
import { Avatar } from '../common/Avatar'

const PIP_W = 112 // w-28
const PIP_H = 160 // h-40
const PIP_EDGE = 8
const PIP_BOTTOM_SAFE = 180 // keep clear of bottom call controls

function clampPip(x: number, y: number) {
  const maxX = Math.max(PIP_EDGE, window.innerWidth - PIP_W - PIP_EDGE)
  const bottomLimit = Math.min(
    window.innerHeight - PIP_H - PIP_BOTTOM_SAFE,
    window.innerHeight - PIP_H - PIP_EDGE,
  )
  const maxY = Math.max(PIP_EDGE, bottomLimit)
  return {
    x: Math.min(Math.max(PIP_EDGE, x), maxX),
    y: Math.min(Math.max(PIP_EDGE, y), maxY),
  }
}

export function CallOverlay() {
  const {
    activeCall,
    callStatus,
    localStream,
    remoteStream,
    remoteProfileName,
    acceptCall,
    rejectCall,
    endCall,
    toggleMute,
    setAudioOutputMode,
    audioOutputMode,
    bluetoothDeviceId,
    isBluetoothConnected,
    refreshAudioOutputs,
    toggleCamera,
    switchToVideo,
    switchCamera,
    videoUpgradeRequest,
    acceptVideoUpgrade,
    declineVideoUpgrade,
  } = useCall()
  const { profilesById } = useApp()
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null)
  const localVideoRef = useRef<HTMLVideoElement | null>(null)
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null)
  const dragRef = useRef<{ pointerId: number; dx: number; dy: number } | null>(null)

  const [audioBlocked, setAudioBlocked] = useState(false)
  const [pipPos, setPipPos] = useState<{ x: number; y: number } | null>(null)
  const [showAudioMenu, setShowAudioMenu] = useState(false)

  useEffect(() => {
    setShowAudioMenu(false)
  }, [activeCall?.callId, callStatus])

  const peer = activeCall?.remoteUserId ? profilesById[activeCall.remoteUserId] : null
  const name =
    remoteProfileName || peer?.display_name || peer?.email?.split('@')[0] || 'NarsiTalk user'

  // Split remote stream: <audio> carries voice, <video> carries video only.
  // Both are NEVER muted; no double-audio/echo.
  const remoteAudioOnly = useMemo(() => {
    if (!remoteStream) return null
    return remoteStream.getAudioTracks().length
      ? new MediaStream(remoteStream.getAudioTracks())
      : null
  }, [remoteStream])
  const remoteVideoOnly = useMemo(() => {
    if (!remoteStream) return null
    return remoteStream.getVideoTracks().length
      ? new MediaStream(remoteStream.getVideoTracks())
      : null
  }, [remoteStream])

  const isConnected = callStatus === 'connected'
  const showRemoteVideo = isConnected && Boolean(remoteVideoOnly)

  // Bind remote audio and attempt playback (autoplay fallback handled below).
  useEffect(() => {
    remoteAudioEl.current = remoteAudioRef.current
    const audio = remoteAudioRef.current
    if (audio) {
      audio.srcObject = remoteAudioOnly
      audio.muted = false
      // Volume/routing handled by applyAudioOutput (earpiece=0.4, speaker/bluetooth=1.0). Never mute/zero.
    }
    void refreshAudioOutputs()
    void applyAudioOutput(audioOutputMode, bluetoothDeviceId)
    void playRemoteMedia().then((ok) => {
      if (!ok && (remoteAudioOnly || remoteVideoOnly)) setAudioBlocked(true)
      else if (ok) setAudioBlocked(false)
    })
  }, [remoteAudioOnly, remoteVideoOnly, audioOutputMode, bluetoothDeviceId, refreshAudioOutputs])

  // Callback ref ensures the stream is attached the moment the <video> mounts.
  const attachRemoteVideoElement = useCallback(
    (node: HTMLVideoElement | null) => {
      remoteVideoRef.current = node
      remoteVideoEl.current = node
      if (!node) return
      if (node.srcObject !== remoteVideoOnly) node.srcObject = remoteVideoOnly
      node.muted = false
      if (remoteVideoOnly) void node.play().catch(() => undefined)
    },
    [remoteVideoOnly],
  )

  // Re-assign and play whenever the remote stream, tracks, or mounted <video> change.
  useEffect(() => {
    const video = remoteVideoRef.current
    remoteVideoEl.current = video
    if (!video || !remoteVideoOnly) return
    if (video.srcObject !== remoteVideoOnly) video.srcObject = remoteVideoOnly
    video.muted = false
    void video.play().catch(() => undefined)

    const tracks = remoteVideoOnly.getVideoTracks()
    const onUnmute = () => {
      const el = remoteVideoRef.current
      if (!el) return
      if (el.srcObject !== remoteVideoOnly) el.srcObject = remoteVideoOnly
      el.muted = false
      void el.play().catch(() => undefined)
    }
    for (const track of tracks) {
      track.onunmute = onUnmute
      track.addEventListener('unmute', onUnmute)
    }
    return () => {
      for (const track of tracks) {
        track.removeEventListener('unmute', onUnmute)
        if (track.onunmute === onUnmute) track.onunmute = null
      }
    }
  }, [remoteVideoOnly, remoteStream, showRemoteVideo, callStatus, activeCall?.callId, activeCall?.callType])

  useEffect(
    () => () => {
      remoteAudioEl.current = null
      remoteVideoEl.current = null
      localVideoEl.current = null
    },
    [],
  )

  useEffect(() => {
    localVideoEl.current = localVideoRef.current
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream
      void localVideoRef.current.play().catch(() => undefined)
    }
  }, [localStream, callStatus, activeCall?.callType])

  // Incoming ringtone / outgoing ringback; stop immediately on answer/reject/end.
  useEffect(() => {
    if (callStatus === 'ringing' && activeCall?.direction === 'incoming') {
      startRingtone('incoming')
      return () => stopRingtone()
    }
    if (callStatus === 'calling' && activeCall?.direction === 'outgoing') {
      startRingtone('ringback')
      return () => stopRingtone()
    }
    stopRingtone()
    return undefined
  }, [callStatus, activeCall?.direction])

  // Display immediately for calling / ringing / connected; hide only when idle
  if (
    !activeCall ||
    (callStatus !== 'calling' && callStatus !== 'ringing' && callStatus !== 'connected')
  ) {
    return null
  }

  const isIncoming = callStatus === 'ringing' && activeCall.direction === 'incoming'
  const showLocalPip = isConnected && activeCall.callType === 'video' && Boolean(localStream)

  const statusText = isIncoming
    ? `Incoming ${activeCall.callType} call...`
    : !isConnected
      ? activeCall.status === 'ringing'
        ? 'Ringing...'
        : 'Calling...'
      : formatDuration(activeCall.elapsed)

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    dragRef.current = {
      pointerId: e.pointerId,
      dx: e.clientX - rect.left,
      dy: e.clientY - rect.top,
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // ignore
    }
  }
  const moveDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    setPipPos(clampPip(e.clientX - drag.dx, e.clientY - drag.dy))
  }
  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== e.pointerId) return
    dragRef.current = null
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      // ignore
    }
  }

  return (
    <div
      className="fixed inset-0 z-[9999] flex flex-col justify-between items-center p-6 sm:p-8 bg-[#09090B] text-white animate-fade-in"
      onClick={() => {
        // Any tap inside the overlay is a user gesture that can unlock/play audio
        void enableRemoteAudio().then((ok) => {
          if (ok) setAudioBlocked(false)
        })
      }}
    >
      {/* Always-mounted dedicated remote audio element (NEVER muted, volume 1.0) */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Remote video fills the entire background in a video call */}
      {showRemoteVideo && (
        <video
          ref={attachRemoteVideoElement}
          autoPlay
          playsInline
          muted={false}
          className="fixed inset-0 h-full w-full object-cover"
        />
      )}
      {!showRemoteVideo && (
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute left-1/2 top-1/3 h-96 w-96 -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet-700/25 blur-[120px]" />
        </div>
      )}
      {/* Subtle gradient so name, timer and controls stay legible over video */}
      {showRemoteVideo && (
        <div className="pointer-events-none fixed inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/80" />
      )}

      {/* Top row */}
      <div className="relative z-10 flex w-full items-start justify-between">
        <div className="flex items-center gap-2">
          {!(isConnected && activeCall.callType === 'video') && (
            <span className="rounded-full border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-violet-300">
              NarsiTalk {activeCall.callType === 'video' ? 'Video' : 'Voice'} Call
            </span>
          )}
          {isConnected && (
            <span className="rounded-full border border-white/10 bg-black/45 px-3 py-1.5 font-mono text-xs text-white shadow-lg">
              {statusText}
            </span>
          )}
        </div>
      </div>

      {/* Freely draggable self-view PiP (finger and mouse via Pointer Events) */}
      {showLocalPip && (
        <div
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="fixed left-0 top-0 z-20 h-40 w-28 rounded-2xl overflow-hidden border-2 border-purple-500 shadow-xl touch-none select-none cursor-grab active:cursor-grabbing"
          style={{
            transform: `translate3d(${pipPos?.x ?? clampPip(window.innerWidth - PIP_W - 16, 72).x}px, ${
              pipPos?.y ?? clampPip(window.innerWidth - PIP_W - 16, 72).y
            }px, 0)`,
          }}
          title="Drag your camera preview"
        >
          <video
            ref={localVideoRef}
            autoPlay
            playsInline
            muted
            className={`pointer-events-none h-full w-full object-cover ${
              activeCall.cameraOn ? '' : 'opacity-0'
            } ${activeCall.facingMode === 'user' ? '-scale-x-100' : ''}`}
          />
          {!activeCall.cameraOn && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#120F1A] text-xs text-zinc-400">
              ME
            </div>
          )}
        </div>
      )}

      <PipBoundsSync active={showLocalPip} setPipPos={setPipPos} />

      {/* Avatar, name, status, live timer (hidden in connected video call to keep remote video clear) */}
      {!(isConnected && activeCall.callType === 'video') && (
        <div className="relative z-10 flex w-full flex-col items-center text-center">
          {!showRemoteVideo && (
            <div
              className={`rounded-full ${isIncoming || callStatus === 'calling' ? 'animate-pulse-ring' : ''}`}
            >
              <Avatar size="xl" profile={peer} className="scale-125" />
            </div>
          )}
          <h2 className="mt-8 text-2xl font-bold drop-shadow-lg sm:text-3xl">{name}</h2>
          <p className="mt-2 text-sm text-violet-200 drop-shadow">{statusText}</p>
          {!isIncoming && (
            <p className="mt-1 truncate font-mono text-[10px] text-zinc-400" title={activeCall.callId}>
              Call ID: {activeCall.callId}
            </p>
          )}
          {isIncoming && <p className="mt-1 text-xs text-violet-200">Tap Answer to connect</p>}
        </div>
      )}
      {isConnected && activeCall.callType === 'video' && <div className="flex-1" />}

      {/* Autoplay-policy fallback (only if .play() was rejected) */}
      {audioBlocked && isConnected && (
        <button
          onClick={(e) => {
            e.stopPropagation()
            void enableRemoteAudio().then((ok) => {
              if (ok) setAudioBlocked(false)
            })
          }}
          className="absolute bottom-32 z-30 flex items-center gap-2 rounded-full border border-violet-400/60 bg-violet-600 px-5 py-3 text-sm font-semibold text-white shadow-xl"
        >
          <Volume2 className="h-4 w-4" /> Tap to enable audio
        </button>
      )}

      {/* Inline prompt when the other person asks to upgrade a voice call to video */}
      {videoUpgradeRequest && isConnected && (
        <div className="absolute inset-x-0 bottom-44 z-30 flex justify-center px-4">
          <div className="w-full max-w-sm rounded-2xl border border-purple-500/40 bg-[#18181B]/95 p-4 text-center shadow-2xl backdrop-blur">
            <p className="text-sm font-semibold text-white">
              {videoUpgradeRequest.name} wants to switch to a video call
            </p>
            <div className="mt-3 flex items-center justify-center gap-3">
              <button
                onClick={declineVideoUpgrade}
                className="flex-1 rounded-full border border-white/15 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/20"
                aria-label="Decline video call"
              >
                Decline
              </button>
              <button
                onClick={() => {
                  unlockAudio()
                  void acceptVideoUpgrade()
                }}
                className="flex-1 rounded-full bg-[#7C3AED] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#8B5CF6]"
                aria-label="Accept video call"
              >
                Accept
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom controls: one horizontal row of circular buttons, red End Call below */}
      <div className="relative z-10 flex w-full max-w-xl flex-col items-center gap-4 safe-bottom">
        {isIncoming ? (
          <div className="flex items-center justify-center gap-4">
            <button
              onClick={rejectCall}
              className="flex h-16 min-w-[140px] items-center justify-center gap-2 rounded-full bg-red-600 px-7 text-base font-semibold text-white shadow-xl transition hover:bg-red-500 active:scale-95"
              aria-label="Reject"
            >
              <PhoneOff className="h-6 w-6" /> Reject
            </button>
            <button
              onClick={() => {
                unlockAudio()
                void playRemoteMedia()
                void acceptCall()
              }}
              className="flex h-16 min-w-[140px] items-center justify-center gap-2 rounded-full bg-green-600 px-7 text-base font-semibold text-white shadow-xl transition hover:bg-green-500 active:scale-95"
              aria-label="Answer"
            >
              <Phone className="h-6 w-6" /> Answer
            </button>
          </div>
        ) : (
          <>
            <div className="flex flex-nowrap items-center justify-center gap-3 sm:gap-4">
              <div className="relative shrink-0">
                <button
                  onClick={() => {
                    void refreshAudioOutputs()
                    setShowAudioMenu((v) => !v)
                  }}
                  title="Audio output"
                  aria-label="Audio output"
                  className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full border transition ${
                    audioOutputMode !== 'earpiece'
                      ? 'border-violet-400/60 bg-violet-500/35 text-white shadow-[0_0_0_1px_rgba(167,139,250,0.25)]'
                      : 'border-white/10 bg-white/5 text-white/70 hover:bg-white/10'
                  }`}
                >
                  {audioOutputMode === 'bluetooth' ? (
                    <Bluetooth className="h-5 w-5" />
                  ) : audioOutputMode === 'speaker' ? (
                    <Volume2 className="h-5 w-5" />
                  ) : (
                    <Volume1 className="h-5 w-5" />
                  )}
                </button>

                {showAudioMenu && (
                  <div className="absolute bottom-16 left-1/2 z-30 w-52 -translate-x-1/2 rounded-2xl border border-purple-500/40 bg-[#18181B] p-2 shadow-2xl">
                    <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">Audio output</p>
                    <AudioMenuOption
                      label="Ear Speaker"
                      selected={audioOutputMode === 'earpiece'}
                      onClick={() => { setAudioOutputMode('earpiece'); setShowAudioMenu(false) }}
                      icon={<Volume1 className="h-4 w-4" />}
                    />
                    <AudioMenuOption
                      label="Loud Speaker"
                      selected={audioOutputMode === 'speaker'}
                      onClick={() => { setAudioOutputMode('speaker'); setShowAudioMenu(false) }}
                      icon={<Speaker className="h-4 w-4" />}
                    />
                    {isBluetoothConnected && (
                      <AudioMenuOption
                        label="Bluetooth"
                        selected={audioOutputMode === 'bluetooth'}
                        onClick={() => { setAudioOutputMode('bluetooth'); setShowAudioMenu(false) }}
                        icon={<Bluetooth className="h-4 w-4" />}
                      />
                    )}
                  </div>
                )}
              </div>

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
                    <CallControl label="Switch to Video" onClick={() => void switchToVideo()}>
                      <Video className="h-5 w-5" />
                    </CallControl>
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
                      <CallControl label="Flip Camera" onClick={() => void switchCamera()}>
                        <RefreshCcw className="h-5 w-5" />
                      </CallControl>
                    </>
                  )}
                </>
              )}
            </div>

            <div className="flex w-full justify-center">
              <button
                onClick={() => {
                  unlockAudio()
                  void playRemoteMedia()
                  endCall()
                }}
                className="flex h-16 min-w-[150px] items-center justify-center gap-2 rounded-full bg-red-600 px-7 text-base font-semibold text-white shadow-xl transition hover:bg-red-500 active:scale-95"
                aria-label={isConnected ? 'End Call' : 'Hang Up'}
              >
                <PhoneOff className="h-6 w-6" /> {isConnected ? 'End Call' : 'Hang Up'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function PipBoundsSync({
  active,
  setPipPos,
}: {
  active: boolean
  setPipPos: React.Dispatch<React.SetStateAction<{ x: number; y: number } | null>>
}) {
  useEffect(() => {
    if (!active) return
    setPipPos((prev) => (prev ? clampPip(prev.x, prev.y) : clampPip(window.innerWidth - PIP_W - 16, 72)))
    const onResize = () => setPipPos((prev) => (prev ? clampPip(prev.x, prev.y) : prev))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [active, setPipPos])
  return null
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
      className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full border transition ${
        active
          ? 'border-violet-400/60 bg-violet-500/35 text-white'
          : 'border-white/15 bg-white/10 text-white hover:bg-white/20'
      }`}
    >
      {children}
    </button>
  )
}









function AudioMenuOption({
  label,
  selected,
  onClick,
  icon,
}: {
  label: string
  selected: boolean
  onClick: () => void
  icon: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${
        selected
          ? 'bg-violet-600/40 text-white ring-1 ring-violet-400/60'
          : 'text-zinc-300 hover:bg-white/10'
      }`}
    >
      <span className={selected ? 'text-violet-300' : 'text-zinc-400'}>{icon}</span>
      <span className="flex-1">{label}</span>
      {selected && <Check className="h-4 w-4 text-violet-300" />}
    </button>
  )
}



