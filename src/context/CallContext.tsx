import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { supabase } from '../lib/supabase'
import type { CallSignal, CallStatus, CallType } from '../lib/types'
import { useAuth } from './AuthContext'
import { useApp } from './AppContext'

export interface ActiveCall {
  status: CallStatus
  callType: CallType
  callId: string
  remoteUserId: string
  direction: 'incoming' | 'outgoing'
  muted: boolean
  cameraOn: boolean
  facingMode: 'user' | 'environment'
  startedAt: number | null
  elapsed: number
}

interface CallValue {
  call: ActiveCall | null
  localStream: MediaStream | null
  remoteStream: MediaStream | null
  startCall: (remoteUserId: string, callType: CallType) => Promise<void>
  acceptCall: () => Promise<void>
  rejectCall: () => void
  endCall: (reason?: string) => void
  toggleMute: () => void
  toggleCamera: () => Promise<void>
  switchCamera: () => Promise<void>
  switchCallType: () => Promise<void>
  remoteProfileName: string | null
}

const CallContext = createContext<CallValue | null>(null)

async function getIceServers(): Promise<RTCIceServer[]> {
  const base: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }]
  const apiKey = import.meta.env.VITE_METERED_TURN_API_KEY as string | undefined
  if (!apiKey) return base
  try {
    const res = await fetch(
      `https://api.metered.ca/api/openrelay/turn?apikey=${encodeURIComponent(apiKey)}`,
    )
    if (!res.ok) return base
    const data = (await res.json()) as { iceServers?: RTCIceServer[] }
    return [...base, ...(data.iceServers || [])]
  } catch {
    return base
  }
}

export function CallProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth()
  const { getProfile, notify } = useApp()
  const me = profile?.id || null

  const [call, setCall] = useState<ActiveCall | null>(null)
  const [localStream, setLocalStream] = useState<MediaStream | null>(null)
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null)
  const [remoteProfileName, setRemoteProfileName] = useState<string | null>(null)

  const callRef = useRef<ActiveCall | null>(null)
  const pcRef = useRef<RTCPeerConnection | null>(null)
  const localRef = useRef<MediaStream | null>(null)
  const remoteRef = useRef<MediaStream | null>(null)
  const pendingIce = useRef<RTCIceCandidateInit[]>([])
  const inboundChannel = useRef<ReturnType<typeof supabase.channel> | null>(null)
  const outboundChannels = useRef<Map<string, ReturnType<typeof supabase.channel>>>(new Map())
  const ringTimer = useRef<number | null>(null)
  const durationTimer = useRef<number | null>(null)
  const offerRef = useRef<RTCSessionDescriptionInit | null>(null)

  callRef.current = call

  const updateCall = useCallback((patch: Partial<ActiveCall> | null) => {
    setCall((prev) => {
      const next = patch === null ? null : prev ? { ...prev, ...patch } : null
      callRef.current = next
      return next
    })
  }, [])

  const getOutboundChannel = useCallback((to: string) => {
    let channel = outboundChannels.current.get(to)
    if (!channel) {
      channel = supabase.channel(`call:${to}`)
      void channel.subscribe()
      outboundChannels.current.set(to, channel)
    }
    return channel
  }, [])

  const signal = useCallback(
    async (to: string, payload: Omit<CallSignal, 'from' | 'to'>) => {
      if (!me) return
      const channel = getOutboundChannel(to)
      // Wait briefly for channel join before broadcasting
      const full: CallSignal = { ...payload, from: me, to }
      const send = () =>
        channel.send({
          type: 'broadcast',
          event: full.type,
          payload: full,
        })
      if (channel.state === 'joined') await send()
      else {
        await new Promise<void>((resolve) => {
          const timeout = window.setTimeout(resolve, 600)
          channel.subscribe((status) => {
            if (status === 'SUBSCRIBED') {
              window.clearTimeout(timeout)
              resolve()
            }
          })
        })
        await send()
      }
    },
    [me, getOutboundChannel],
  )

  const clearTimers = useCallback(() => {
    if (ringTimer.current) {
      window.clearTimeout(ringTimer.current)
      ringTimer.current = null
    }
    if (durationTimer.current) {
      window.clearInterval(durationTimer.current)
      durationTimer.current = null
    }
  }, [])

  const stopMedia = useCallback(() => {
    clearTimers()
    localRef.current?.getTracks().forEach((t) => t.stop())
    localRef.current = null
    remoteRef.current = null
    try {
      pcRef.current?.close()
    } catch {
      // ignore
    }
    pcRef.current = null
    pendingIce.current = []
    offerRef.current = null
    setLocalStream(null)
    setRemoteStream(null)
  }, [clearTimers])

  const cleanup = useCallback(() => {
    stopMedia()
    updateCall(null)
    setRemoteProfileName(null)
  }, [stopMedia, updateCall])

  const recordCallLog = useCallback(
    (
      current: ActiveCall,
      status: 'completed' | 'missed' | 'declined' | 'busy' | 'no_answer',
      durationSeconds: number,
    ) => {
      // Caller records a single shared row visible in both users' call history
      if (current.direction !== 'outgoing' || !me) return
      void supabase.from('call_logs').insert({
        caller_id: me,
        callee_id: current.remoteUserId,
        call_type: current.callType,
        status,
        duration_seconds: Math.max(0, Math.round(durationSeconds)),
      })
    },
    [me],
  )

  const statusFromReason = (
    reason: string | undefined,
    durationSeconds: number,
  ): 'completed' | 'missed' | 'declined' | 'busy' | 'no_answer' => {
    if (reason === 'declined') return 'declined'
    if (reason === 'busy') return 'busy'
    if (reason === 'No answer') return 'no_answer'
    return durationSeconds > 0 ? 'completed' : 'missed'
  }

  const endCall = useCallback(
    (reason?: string) => {
      const current = callRef.current
      if (current) {
        recordCallLog(current, statusFromReason(reason, current.elapsed), current.elapsed)
        // Broadcast both events for compatibility with all signaling listeners
        void signal(current.remoteUserId, {
          type: 'end_call',
          callId: current.callId,
          callType: current.callType,
          reason,
        })
        void signal(current.remoteUserId, {
          type: 'CALL_END',
          callId: current.callId,
          callType: current.callType,
          reason,
        })
      }
      stopMedia()
      updateCall(current ? { status: 'ended' } : null)
      if (current) {
        window.setTimeout(() => {
          if (callRef.current?.callId === current.callId && callRef.current.status === 'ended') {
            updateCall(null)
            setRemoteProfileName(null)
          }
        }, 450)
      }
      if (reason) notify(reason, 'info')
    },
    [signal, stopMedia, updateCall, notify, recordCallLog],
  )

  const createPeer = useCallback(
    async (remoteUserId: string, callId: string, callType: CallType) => {
      const iceServers = await getIceServers()
      const pc = new RTCPeerConnection({ iceServers })
      pcRef.current = pc

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void signal(remoteUserId, {
            type: 'ICE_CANDIDATE',
            callId,
            callType: callRef.current?.callType || callType,
            candidate: event.candidate.toJSON(),
          })
        }
      }

      pc.ontrack = (event) => {
        const stream = event.streams[0] || new MediaStream([event.track])
        remoteRef.current = stream
        setRemoteStream(stream)
      }

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          const current = callRef.current
          if (current && current.callId === callId && current.status === 'active') {
            notify('Connection lost', 'error')
            cleanup()
          }
        }
      }
      return pc
    },
    [signal, notify, cleanup],
  )

  const flushIce = useCallback(async () => {
    const pc = pcRef.current
    if (!pc || !pc.remoteDescription) return
    for (const candidate of pendingIce.current) {
      try {
        await pc.addIceCandidate(candidate)
      } catch (err) {
        console.warn('ICE candidate error', err)
      }
    }
    pendingIce.current = []
  }, [])

  const buildLocalMedia = useCallback(async (callType: CallType, facingMode: 'user' | 'environment' = 'user') => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: callType === 'video' ? { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } } : false,
    })
    localRef.current = stream
    setLocalStream(stream)
    return stream
  }, [])

  const startDuration = useCallback(() => {
    if (durationTimer.current) window.clearInterval(durationTimer.current)
    const startedAt = Date.now()
    updateCall({ status: 'active', startedAt, elapsed: 0 })
    durationTimer.current = window.setInterval(() => {
      const current = callRef.current
      if (!current?.startedAt) return
      updateCall({ elapsed: Math.floor((Date.now() - current.startedAt) / 1000) })
    }, 1000)
  }, [updateCall])

  const startCall = useCallback(
    async (remoteUserId: string, callType: CallType) => {
      if (callRef.current) {
        notify('You are already in a call', 'error')
        return
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        notify('Calls require a secure browser context (HTTPS)', 'error')
        return
      }
      const callId = crypto.randomUUID()
      try {
        const stream = await buildLocalMedia(callType)
        const pc = await createPeer(remoteUserId, callId, callType)
        stream.getTracks().forEach((track) => pc.addTrack(track, stream))
        updateCall({
          status: 'ringing',
          callType,
          callId,
          remoteUserId,
          direction: 'outgoing',
          muted: false,
          cameraOn: callType === 'video',
          facingMode: 'user',
          startedAt: null,
          elapsed: 0,
        })
        await signal(remoteUserId, {
          type: 'incoming_call',
          callId,
          callType,
          callerName: profile?.display_name || profile?.email?.split('@')[0] || 'NarsiTalk user',
        })
        const offer = await pc.createOffer()
        await pc.setLocalDescription(offer)
        await signal(remoteUserId, {
          type: 'CALL_OFFER',
          callId,
          callType,
          sdp: pc.localDescription?.toJSON() || offer,
        })
        ringTimer.current = window.setTimeout(() => {
          endCall('No answer')
        }, 45000)
      } catch (err) {
        console.error('startCall', err)
        cleanup()
        notify('Could not access microphone or camera', 'error')
      }
    },
    [buildLocalMedia, createPeer, updateCall, signal, endCall, cleanup, notify, profile],
  )

  const acceptCall = useCallback(async () => {
    const current = callRef.current
    if (!current || current.status !== 'incoming' || !offerRef.current) return
    try {
      const stream = await buildLocalMedia(current.callType, current.facingMode)
      const pc = await createPeer(current.remoteUserId, current.callId, current.callType)
      stream.getTracks().forEach((track) => pc.addTrack(track, stream))
      await pc.setRemoteDescription(offerRef.current)
      await flushIce()
      const answer = await pc.createAnswer()
      await pc.setLocalDescription(answer)
      await signal(current.remoteUserId, {
        type: 'CALL_ANSWER',
        callId: current.callId,
        callType: current.callType,
        sdp: pc.localDescription?.toJSON() || answer,
      })
      startDuration()
    } catch (err) {
      console.error('acceptCall', err)
      endCall('Could not start call — check permissions')
    }
  }, [buildLocalMedia, createPeer, flushIce, signal, startDuration, endCall])

  const rejectCall = useCallback(() => {
    const current = callRef.current
    if (!current) return
    void signal(current.remoteUserId, {
      type: 'end_call',
      callId: current.callId,
      callType: current.callType,
      reason: 'declined',
    })
    void signal(current.remoteUserId, {
      type: 'CALL_REJECT',
      callId: current.callId,
      callType: current.callType,
      reason: 'declined',
    })
    cleanup()
  }, [signal, cleanup])

  const toggleMute = useCallback(() => {
    const audio = localRef.current?.getAudioTracks()[0]
    if (!audio) return
    audio.enabled = !audio.enabled
    updateCall({ muted: !audio.enabled })
  }, [updateCall])

  const toggleCamera = useCallback(async () => {
    const current = callRef.current
    if (!current || !pcRef.current) return
    const video = localRef.current?.getVideoTracks()[0]
    if (video) {
      video.enabled = !video.enabled
      updateCall({ cameraOn: video.enabled })
      return
    }
    // Upgrade audio call to video
    try {
      const videoStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: current.facingMode } })
      const track = videoStream.getVideoTracks()[0]
      localRef.current?.addTrack(track)
      pcRef.current.addTrack(track, localRef.current || videoStream)
      setLocalStream(new MediaStream(localRef.current?.getTracks() || [track]))
      updateCall({ cameraOn: true, callType: 'video' })
      const offer = await pcRef.current.createOffer()
      await pcRef.current.setLocalDescription(offer)
      await signal(current.remoteUserId, {
        type: 'CALL_OFFER',
        callId: current.callId,
        callType: 'video',
        sdp: pcRef.current.localDescription?.toJSON() || offer,
      })
    } catch (err) {
      console.error('toggleCamera', err)
      notify('Camera unavailable', 'error')
    }
  }, [updateCall, signal, notify])

  const switchCamera = useCallback(async () => {
    const current = callRef.current
    const pc = pcRef.current
    const local = localRef.current
    if (!current || !pc || !local) return
    const nextFacing: 'user' | 'environment' =
      current.facingMode === 'user' ? 'environment' : 'user'
    try {
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: nextFacing } },
      })
      const newTrack = newStream.getVideoTracks()[0]
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video')
      if (sender) await sender.replaceTrack(newTrack)
      else {
        pc.addTrack(newTrack, newStream)
        const offer = await pc.createOffer()
        await pc.setLocalDescription(offer)
        await signal(current.remoteUserId, {
          type: 'CALL_OFFER',
          callId: current.callId,
          callType: current.callType,
          sdp: pc.localDescription?.toJSON() || offer,
        })
      }
      local.getVideoTracks().forEach((t) => {
        local.removeTrack(t)
        t.stop()
      })
      local.addTrack(newTrack)
      newStream.getVideoTracks().forEach((t) => {
        if (t !== newTrack) t.stop()
      })
      setLocalStream(new MediaStream(local.getTracks()))
      updateCall({ facingMode: nextFacing, cameraOn: true, callType: 'video' })
    } catch (err) {
      console.error('switchCamera', err)
      notify('Could not switch camera', 'error')
    }
  }, [updateCall, signal, notify])

  const switchCallType = useCallback(async () => {
    const current = callRef.current
    if (!current || current.status !== 'active' || !pcRef.current) return
    const nextType: CallType = current.callType === 'audio' ? 'video' : 'audio'
    if (nextType === 'video') {
      await toggleCamera()
      return
    }
    const video = localRef.current?.getVideoTracks()[0]
    if (video) video.enabled = false
    updateCall({ callType: 'audio', cameraOn: false })
    const offer = await pcRef.current.createOffer()
    await pcRef.current.setLocalDescription(offer)
    await signal(current.remoteUserId, {
      type: 'CALL_OFFER',
      callId: current.callId,
      callType: 'audio',
      sdp: pcRef.current.localDescription?.toJSON() || offer,
    })
  }, [toggleCamera, updateCall, signal])

  // Incoming signaling channel
  useEffect(() => {
    if (!me) return
    const outbound = outboundChannels.current
    const channel = supabase.channel(`call:${me}`)
    inboundChannel.current = channel

    channel
      .on('broadcast', { event: 'incoming_call' }, ({ payload }) => {
        const sig = payload as CallSignal
        if (sig.from === me || !sig.callId) return
        const current = callRef.current
        if (current && current.callId === sig.callId) return
        if (current) {
          void signal(sig.from, {
            type: 'CALL_REJECT',
            callId: sig.callId,
            callType: sig.callType,
            reason: 'busy',
          })
          return
        }
        if (sig.callerName) setRemoteProfileName(sig.callerName)
        updateCall({
          status: 'incoming',
          callType: sig.callType,
          callId: sig.callId,
          remoteUserId: sig.from,
          direction: 'incoming',
          muted: false,
          cameraOn: sig.callType === 'video',
          facingMode: 'user',
          startedAt: null,
          elapsed: 0,
        })
      })
      .on('broadcast', { event: 'CALL_OFFER' }, ({ payload }) => {
        const sig = payload as CallSignal
        if (sig.from === me || !sig.callId) return
        const current = callRef.current
        if (current && current.status === 'active' && current.callId === sig.callId) {
          // Mid-call renegotiation (voice/video switch)
          void (async () => {
            const pc = pcRef.current
            if (!pc || !sig.sdp) return
            await pc.setRemoteDescription(sig.sdp)
            await flushIce()
            const answer = await pc.createAnswer()
            await pc.setLocalDescription(answer)
            await signal(sig.from, {
              type: 'CALL_ANSWER',
              callId: sig.callId,
              callType: sig.callType,
              sdp: pc.localDescription?.toJSON() || answer,
            })
            updateCall({ callType: sig.callType, cameraOn: sig.callType === 'video' })
          })()
          return
        }
        if (current) {
          void signal(sig.from, {
            type: 'CALL_REJECT',
            callId: sig.callId,
            callType: sig.callType,
            reason: 'busy',
          })
          return
        }
        offerRef.current = sig.sdp || null
        updateCall({
          status: 'incoming',
          callType: sig.callType,
          callId: sig.callId,
          remoteUserId: sig.from,
          direction: 'incoming',
          muted: false,
          cameraOn: sig.callType === 'video',
          facingMode: 'user',
          startedAt: null,
          elapsed: 0,
        })
      })
      .on('broadcast', { event: 'CALL_ANSWER' }, ({ payload }) => {
        const sig = payload as CallSignal
        const current = callRef.current
        if (!current || current.remoteUserId !== sig?.from || current.callId !== sig?.callId) return
        if (current.status !== 'ringing' && current.status !== 'active') return
        void (async () => {
          const pc = pcRef.current
          if (!pc || !sig.sdp) return
          await pc.setRemoteDescription(sig.sdp)
          await flushIce()
        })()
        if (ringTimer.current) {
          window.clearTimeout(ringTimer.current)
          ringTimer.current = null
        }
        if (current.status !== 'active') startDuration()
      })
      .on('broadcast', { event: 'ICE_CANDIDATE' }, ({ payload }) => {
        const sig = payload as CallSignal
        const current = callRef.current
        if (!current || current.remoteUserId !== sig?.from || current.callId !== sig?.callId) return
        if (!sig.candidate) return
        const pc = pcRef.current
        if (pc?.remoteDescription) {
          void pc.addIceCandidate(sig.candidate).catch(() => undefined)
        } else {
          pendingIce.current.push(sig.candidate)
        }
      })
      .on('broadcast', { event: 'CALL_REJECT' }, ({ payload }) => {
        const sig = payload as CallSignal
        const current = callRef.current
        if (!current || current.remoteUserId !== sig?.from || current.callId !== sig?.callId) return
        recordCallLog(current, sig.reason === 'busy' ? 'busy' : 'declined', current.elapsed)
        cleanup()
        notify(sig.reason === 'busy' ? 'User is busy' : 'Call declined', 'info')
      })
      .on('broadcast', { event: 'CALL_END' }, ({ payload }) => {
        const sig = payload as CallSignal
        const current = callRef.current
        if (!current || current.remoteUserId !== sig?.from || current.callId !== sig?.callId) return
        const wasActive = current.status === 'active'
        recordCallLog(current, statusFromReason(sig.reason, current.elapsed), current.elapsed)
        cleanup()
        notify('Call ended', 'info')
        if (wasActive && sig.reason === 'No answer') notify('No answer', 'info')
      })
      .on('broadcast', { event: 'end_call' }, ({ payload }) => {
        const sig = payload as CallSignal
        const current = callRef.current
        if (!current || current.remoteUserId !== sig?.from || current.callId !== sig?.callId) return
        recordCallLog(current, statusFromReason(sig.reason, current.elapsed), current.elapsed)
        cleanup()
        notify(sig.reason === 'declined' ? 'Call declined' : 'Call ended', 'info')
      })
      .subscribe()

    return () => {
      cleanup()
      supabase.removeChannel(channel)
      inboundChannel.current = null
      outbound.forEach((ch) => supabase.removeChannel(ch))
      outbound.clear()
    }
  }, [me, cleanup, flushIce, signal, updateCall, startDuration, notify, recordCallLog])

  // Resolve caller profile for display
  useEffect(() => {
    if (!call?.remoteUserId) return
    void getProfile(call.remoteUserId).then((p) => {
      setRemoteProfileName(p?.display_name || p?.email?.split('@')[0] || 'Unknown caller')
    })
  }, [call?.remoteUserId, getProfile])

  // Expose remote user's name via a WeakMap-like property on the context value
  const value: CallValue = {
    call,
    localStream,
    remoteStream,
    remoteProfileName,
    startCall,
    acceptCall,
    rejectCall,
    endCall,
    toggleMute,
    toggleCamera,
    switchCamera,
    switchCallType,
  }

  return <CallContext.Provider value={value}>{children}</CallContext.Provider>
}

export function useCall(): CallValue {
  const ctx = useContext(CallContext)
  if (!ctx) throw new Error('useCall must be used inside CallProvider')
  return ctx
}
