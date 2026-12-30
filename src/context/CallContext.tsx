import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import {
  applyAudioOutput,
  defaultAudioOutputMode,
  detectBluetoothAudioOutput,
  localVideoEl,
  playRemoteMedia,
  remoteVideoEl,
} from '../lib/callMedia'
import { stopRingtone, unlockAudio } from '../lib/callAudio'
import { closeIncomingCallNotification, showBackgroundNotification } from '../lib/notifications'
import type {
  CallLogStatus,
  CallLogType,
  CallRecord,
  CallSignal,
  CallStatus,
  CallType,
} from '../lib/types'
import { useAuth } from './AuthContext'
import { useApp } from './AppContext'

export type GlobalCallStatus = 'idle' | 'calling' | 'ringing' | 'connected'

export type AudioOutputMode = 'earpiece' | 'speaker' | 'bluetooth'

function notifyIncomingCall(callerName: string, callType: CallType, callId?: string) {
  showBackgroundNotification(
    callerName || 'NarsiTalk',
    callType === 'video' ? 'Incoming video call' : 'Incoming voice call',
    { type: 'call', tag: 'incoming-call', callId },
  )
}

export interface ActiveCall {
  status: CallStatus
  callType: CallType
  callId: string
  conversationId: string | null
  remoteUserId: string
  direction: 'incoming' | 'outgoing'
  muted: boolean
  cameraOn: boolean
  speakerOn: boolean
  audioOutputMode: AudioOutputMode
  answered: boolean
  facingMode: 'user' | 'environment'
  startedAt: number | null
  elapsed: number
}

interface CallValue {
  call: ActiveCall | null
  activeCall: ActiveCall | null
  activeCallId: string | null
  incomingCall: ActiveCall | null
  callStatus: GlobalCallStatus
  localStream: MediaStream | null
  remoteStream: MediaStream | null
  startCall: (remoteUserId: string, callType: CallType, conversationId?: string) => Promise<void>
  openCallById: (callId: string) => Promise<void>
  acceptCall: () => Promise<void>
  rejectCall: () => void
  endCall: (reason?: string) => void
  toggleMute: () => void
  setAudioOutputMode: (mode: AudioOutputMode) => void
  audioOutputMode: AudioOutputMode
  bluetoothDeviceId: string | null
  isBluetoothConnected: boolean
  refreshAudioOutputs: () => Promise<void>
  toggleCamera: () => Promise<void>
  switchToVideo: () => Promise<void>
  switchCamera: () => Promise<void>
  switchCallType: () => Promise<void>
  videoUpgradeRequest: { userId: string; name: string } | null
  acceptVideoUpgrade: () => Promise<void>
  declineVideoUpgrade: () => void
  unseenMissedCount: number
  markMissedCallsSeen: () => void
  remoteProfileName: string | null
}

const CallContext = createContext<CallValue | null>(null)

const ACTIVE_CALL_STATUSES: CallLogStatus[] = ['calling', 'ringing', 'ongoing']

const toLogType = (type: CallType): CallLogType => (type === 'video' ? 'video' : 'voice')
const fromLogType = (type: CallLogType): CallType => (type === 'video' ? 'video' : 'audio')

export const CALL_ID_CHANGE_EVENT = 'narsitalk:call-id-change'

function syncCallIdToUrl(callId: string | null) {
  try {
    const url = new URL(window.location.href)
    if (callId) url.searchParams.set('call_id', callId)
    else url.searchParams.delete('call_id')
    window.history.replaceState(null, '', url.pathname + url.search + url.hash)
    window.dispatchEvent(new Event(CALL_ID_CHANGE_EVENT))
  } catch {
    // ignore URL errors
  }
}

async function getIceServers(): Promise<RTCIceServer[]> {
  const servers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ]
  // Env-configured TURN (preferred)
  const turnUrl = import.meta.env.VITE_TURN_URL as string | undefined
  const turnUsername = import.meta.env.VITE_TURN_USERNAME as string | undefined
  const turnCredential = import.meta.env.VITE_TURN_CREDENTIAL as string | undefined
  if (turnUrl) {
    servers.push({
      urls: turnUrl.split(',').map((u) => u.trim()).filter(Boolean),
      ...(turnUsername ? { username: turnUsername } : {}),
      ...(turnCredential ? { credential: turnCredential } : {}),
    })
  } else {
    // Free Open Relay / Metered TURN fallback so mobile data <-> Wi-Fi calls connect
    const free = { username: 'openrelayproject', credential: 'openrelayproject' }
    for (const urls of [
      'turn:openrelay.metered.ca:80',
      'turn:openrelay.metered.ca:443',
      'turn:openrelay.metered.ca:443?transport=tcp',
    ]) {
      servers.push({ urls, ...free })
    }
  }
  const apiKey = import.meta.env.VITE_METERED_TURN_API_KEY as string | undefined
  if (apiKey) {
    try {
      const res = await fetch(
        `https://api.metered.ca/api/openrelay/turn?apikey=${encodeURIComponent(apiKey)}`,
      )
      if (res.ok) {
        const data = (await res.json()) as { iceServers?: RTCIceServer[] }
        servers.push(...(data.iceServers || []))
      }
    } catch {
      // keep configured/fallback servers
    }
  }
  return servers
}

export function CallProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth()
  const { getProfile, notify, summaries } = useApp()
  const me = profile?.id || null
  const myName = profile?.display_name || profile?.email?.split('@')[0] || 'NarsiTalk user'
  const myNameRef = useRef(myName)
  myNameRef.current = myName
  const summariesRef = useRef(summaries)
  summariesRef.current = summaries

  const [call, setCall] = useState<ActiveCall | null>(null)
  const [localStream, setLocalStream] = useState<MediaStream | null>(null)
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null)
  const [remoteProfileName, setRemoteProfileName] = useState<string | null>(null)
  const [missedCalls, setMissedCalls] = useState<CallRecord[]>([])
  const [bluetoothDeviceId, setBluetoothDeviceId] = useState<string | null>(null)
  const [videoUpgradeRequest, setVideoUpgradeRequest] = useState<{
    userId: string
    name: string
  } | null>(null)
  const videoUpgradeRef = useRef<{ userId: string; name: string } | null>(null)
  videoUpgradeRef.current = videoUpgradeRequest
  const [seenMissedIds, setSeenMissedIds] = useState<Set<string>>(() => {
    try {
      return new Set(
        JSON.parse(localStorage.getItem(`narsitalk-seen-missed:${me || ''}`) || '[]') as string[],
      )
    } catch {
      return new Set()
    }
  })

  const callRef = useRef<ActiveCall | null>(null)
  const pcRef = useRef<RTCPeerConnection | null>(null)
  const localRef = useRef<MediaStream | null>(null)
  const remoteRef = useRef<MediaStream | null>(null)
  const pendingIceCandidatesRef = useRef<RTCIceCandidateInit[]>([])
  const outboundChannels = useRef<
    Map<string, { channel: RealtimeChannel; ready: Promise<void> }>
  >(new Map())
  const ringTimer = useRef<number | null>(null)
  const durationTimer = useRef<number | null>(null)
  const offerRef = useRef<RTCSessionDescriptionInit | null>(null)
  const missedAlertHandled = useRef<Set<string>>(new Set())
  const answeredHandled = useRef<Set<string>>(new Set())
  const incomingDbHandled = useRef<Set<string>>(new Set())
  const remoteProfileNameRef = useRef<string | null>(null)
  const bluetoothDeviceIdRef = useRef<string | null>(null)

  callRef.current = call
  remoteProfileNameRef.current = remoteProfileName
  bluetoothDeviceIdRef.current = bluetoothDeviceId


  const readCall = useCallback((): ActiveCall | null => callRef.current, [])

  const callStatus: GlobalCallStatus = !call
    ? 'idle'
    : call.status === 'incoming'
      ? 'ringing'
      : call.status === 'active'
        ? 'connected'
        : 'calling'

  const updateCall = useCallback((patch: Partial<ActiveCall> | null) => {
    // Keep the ref synchronous so rapid call start / URL sync never races with React rendering
    const prev = callRef.current
    const next: ActiveCall | null =
      patch === null ? null : ({ ...(prev || {}), ...patch } as ActiveCall)
    callRef.current = next
    setCall(next)
  }, [])

  const refreshAudioOutputs = useCallback(async () => {
    const id = await detectBluetoothAudioOutput()
    setBluetoothDeviceId(id)
    bluetoothDeviceIdRef.current = id
    // If bluetooth was selected but device disappeared, fall back to loudspeaker.
    const current = callRef.current
    if (current?.audioOutputMode === 'bluetooth' && !id) {
      updateCall({ audioOutputMode: 'speaker', speakerOn: true })
      void applyAudioOutput('speaker', null)
    }
  }, [updateCall])

  useEffect(() => {
    void refreshAudioOutputs()
    const md = navigator.mediaDevices as MediaDevices & {
      addEventListener?: (type: string, listener: () => void) => void
      removeEventListener?: (type: string, listener: () => void) => void
    }
    const onChange = () => void refreshAudioOutputs()
    md.addEventListener?.('devicechange', onChange)
    return () => md.removeEventListener?.('devicechange', onChange)
  }, [refreshAudioOutputs])

  const setAudioOutputMode = useCallback(
    (mode: AudioOutputMode) => {
      const current = callRef.current
      const nextMode: AudioOutputMode =
        mode === 'bluetooth' && !bluetoothDeviceIdRef.current ? 'speaker' : mode
      updateCall({
        audioOutputMode: nextMode,
        speakerOn: nextMode !== 'earpiece',
      })
      void applyAudioOutput(nextMode, bluetoothDeviceIdRef.current)
      if (current) void playRemoteMedia()
    },
    [updateCall],
  )


  /**
   * Sends a broadcast on the receiver's exact channel supabase.channel(`call:${to}`).
   * Subscribes once and awaits SUBSCRIBED before sending so events are never dropped.
   */
  const getOutboundChannel = useCallback((to: string) => {
    let entry = outboundChannels.current.get(to)
    if (
      entry &&
      (entry.channel.state === 'closed' ||
        entry.channel.state === 'errored' ||
        entry.channel.state === 'leaving')
    ) {
      outboundChannels.current.delete(to)
      entry = undefined
    }
    if (!entry) {
      const channel = supabase.channel(`call:${to}`)
      const ready = new Promise<void>((resolve) => {
        channel.subscribe((status) => {
          if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            resolve()
          }
        })
      })
      entry = { channel, ready }
      outboundChannels.current.set(to, entry)
    }
    return entry
  }, [])

  const signal = useCallback(
    async (to: string, payload: Omit<CallSignal, 'from' | 'to'>) => {
      if (!me || !to) return
      const full: CallSignal = { ...payload, from: me, to }
      let entry = getOutboundChannel(to)
      await entry.ready
      let result = await entry.channel.send({
        type: 'broadcast',
        event: full.type,
        payload: full,
      })
      if (result !== 'ok') {
        outboundChannels.current.delete(to)
        entry = getOutboundChannel(to)
        await entry.ready
        result = await entry.channel.send({
          type: 'broadcast',
          event: full.type,
          payload: full,
        })
      }
      if (result !== 'ok') console.warn('Call broadcast failed', full.type, result)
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
    pendingIceCandidatesRef.current = []
    offerRef.current = null
    setLocalStream(null)
    setRemoteStream(null)
  }, [clearTimers])

  const cleanup = useCallback(() => {
    closeIncomingCallNotification()
    stopRingtone()
    stopMedia()
    updateCall(null)
    setRemoteProfileName(null)
    setVideoUpgradeRequest(null)
    videoUpgradeRef.current = null
    syncCallIdToUrl(null)
  }, [stopMedia, updateCall])

  const updateCallRecord = useCallback(
    async (
      callId: string,
      status: CallLogStatus,
      opts?: { ended?: boolean; answered?: boolean },
    ) => {
      const patch: Record<string, unknown> = { status }
      if (opts?.ended) patch.ended_at = new Date().toISOString()
      if (opts?.answered) patch.answered_at = new Date().toISOString()
      await supabase.from('calls').update(patch).eq('id', callId)
    },
    [],
  )

  const insertSystemMissedPill = useCallback(
    async (info: {
      callId: string
      conversationId: string | null
      callType: CallLogType
      callerName: string
    }) => {
      if (!me || !info.conversationId) return
      await supabase.from('messages').upsert(
        {
          conversation_id: info.conversationId,
          sender_id: me,
          body: `Missed ${info.callType} call from ${info.callerName}`,
          system_type: info.callType === 'video' ? 'missed_video_call' : 'missed_voice_call',
          call_id: info.callId,
        },
        { onConflict: 'call_id', ignoreDuplicates: true },
      )
    },
    [me],
  )

  const alertMissedCall = useCallback(
    (info: {
      callId: string
      conversationId: string | null
      callType: CallLogType
      callerName: string
      showToast?: boolean
    }) => {
      if (missedAlertHandled.current.has(info.callId)) return
      missedAlertHandled.current.add(info.callId)
      if (info.showToast !== false) {
        notify(`You have a missed call from ${info.callerName}`, 'error')
      }
      void insertSystemMissedPill(info)
    },
    [notify, insertSystemMissedPill],
  )

  const startDuration = useCallback(
    (startedAt = Date.now()) => {
      if (durationTimer.current) window.clearInterval(durationTimer.current)
      updateCall({ status: 'active', answered: true, startedAt, elapsed: 0 })
      durationTimer.current = window.setInterval(() => {
        updateCall({ elapsed: Math.floor((Date.now() - startedAt) / 1000) })
      }, 1000)
    },
    [updateCall],
  )

  /** Finalizes the call in `calls`, broadcasts end_call, stops timer/ringtone/media, closes overlay. */
  const finishCall = useCallback(
    (status: CallLogStatus, reason?: string) => {
      const current = callRef.current
      if (!current) return
      if (ringTimer.current) {
        window.clearTimeout(ringTimer.current)
        ringTimer.current = null
      }
      void updateCallRecord(current.callId, status, { ended: true })
      void signal(current.remoteUserId, {
        type: 'end_call',
        callId: current.callId,
        callType: current.callType,
        conversationId: current.conversationId,
        status,
        reason,
        callerName: myNameRef.current,
      })
      cleanup()
      if (reason) notify(reason, 'info')
    },
    [updateCallRecord, signal, cleanup, notify],
  )

  const endCall = useCallback(
    (reason?: string) => {
      const current = callRef.current
      if (!current) return
      const status: CallLogStatus = current.answered ? 'ended' : 'missed'
      void signal(current.remoteUserId, {
        type: 'CALL_END',
        callId: current.callId,
        callType: current.callType,
        conversationId: current.conversationId,
        status,
        reason,
        callerName: myNameRef.current,
      })
      finishCall(status, reason)
    },
    [signal, finishCall],
  )

  const createPeer = useCallback(
    async (remoteUserId: string, callId: string, callType: CallType) => {
      if (pcRef.current) return pcRef.current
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
        // Keep one persistent remote MediaStream containing every incoming audio + video track.
        let remote = remoteRef.current
        if (!remote) {
          remote = new MediaStream()
          remoteRef.current = remote
        }
        const incoming = event.streams[0]
        if (incoming) {
          for (const track of incoming.getTracks()) {
            if (!remote.getTracks().some((t) => t.id === track.id)) remote.addTrack(track)
          }
        }
        if (event.track && !remote.getTracks().some((t) => t.id === event.track.id)) {
          remote.addTrack(event.track)
        }
        // Publish a fresh MediaStream reference so consumers re-bind the new tracks.
        setRemoteStream(new MediaStream(remote.getTracks()))

        if (event.track.kind === 'video') {
          // Recover from black/stalled remote video as soon as frames start arriving.
          const reattachVideo = () => {
            const video = remoteVideoEl.current
            if (!video) return
            const current = remoteRef.current
            if (current) {
              const videoOnly = new MediaStream(current.getVideoTracks())
              if (video.srcObject !== videoOnly) video.srcObject = videoOnly
            }
            video.muted = false
            void video.play().catch(() => undefined)
            void playRemoteMedia()
          }
          event.track.onunmute = reattachVideo
        }
        void playRemoteMedia()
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
    // Drain in batches so candidates arriving while we await addIceCandidate are not lost.
    while (pendingIceCandidatesRef.current.length > 0) {
      const batch = pendingIceCandidatesRef.current.splice(0)
      for (const candidate of batch) {
        try {
          await pc.addIceCandidate(candidate)
        } catch (err) {
          console.warn('ICE candidate error', err)
        }
      }
    }
  }, [])

  const attachLocalTracks = useCallback((pc: RTCPeerConnection, stream: MediaStream) => {
    for (const track of stream.getTracks()) {
      if (!pc.getSenders().some((s) => s.track === track)) pc.addTrack(track, stream)
    }
  }, [])

  const buildLocalMedia = useCallback(
    async (callType: CallType, facingMode: 'user' | 'environment' = 'user') => {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video:
          callType === 'video'
            ? { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } }
            : false,
      })
      localRef.current = stream
      setLocalStream(stream)
      return stream
    },
    [],
  )

  /** Only acquires mic/camera AFTER the call is answered. */
  const ensureLocalMedia = useCallback(
    async (current: ActiveCall) => {
      if (localRef.current) return localRef.current
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Media unavailable')
      const stream = await buildLocalMedia(current.callType, current.facingMode)
      if (readCall()?.callId !== current.callId) {
        stream.getTracks().forEach((t) => t.stop())
        return null
      }
      return stream
    },
    [buildLocalMedia, readCall],
  )

  const sendOffer = useCallback(
    async (current: ActiveCall, stream: MediaStream) => {
      const pc = await createPeer(current.remoteUserId, current.callId, current.callType)
      attachLocalTracks(pc, stream)
      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)
      await signal(current.remoteUserId, {
        type: 'CALL_OFFER',
        callId: current.callId,
        callType: current.callType,
        conversationId: current.conversationId,
        sdp: pc.localDescription?.toJSON() || offer,
      })
    },
    [createPeer, attachLocalTracks, signal],
  )

  /** Caller receives call_answered / ongoing status: start timer and now open mic/camera. */
  const handleCallAnswered = useCallback(
    (current: ActiveCall, answeredAt?: string) => {
      if (answeredHandled.current.has(current.callId)) return
      answeredHandled.current.add(current.callId)
      closeIncomingCallNotification()
      if (ringTimer.current) {
        window.clearTimeout(ringTimer.current)
        ringTimer.current = null
      }
      if (current.status !== 'active') {
        startDuration(answeredAt ? new Date(answeredAt).getTime() : Date.now())
      }
      void (async () => {
        try {
          const stream = await ensureLocalMedia(current)
          if (stream) await sendOffer(current, stream)
        } catch (err) {
          console.error('handleCallAnswered', err)
          notify('Could not access microphone or camera', 'error')
        }
      })()
    },
    [startDuration, ensureLocalMedia, sendOffer, notify],
  )

  const resolveConversationId = useCallback((remoteUserId: string): string | null => {
    return (
      summariesRef.current.find((s) => s.other?.id === remoteUserId)?.conversation.id ||
      summariesRef.current.find((s) => !s.member.is_locked && s.other?.id === remoteUserId)
        ?.conversation.id ||
      null
    )
  }, [])

  /** Called immediately on tapping voice/video in the chat header; no mic/camera yet. */
  const startCall = useCallback(
    async (remoteUserId: string, callType: CallType, conversationId?: string) => {
      if (callRef.current) {
        notify('You are already in a call', 'error')
        return
      }
      if (!me || !remoteUserId) return

      const convId = conversationId || resolveConversationId(remoteUserId)
      if (!convId) {
        notify('Open the chat before starting a call', 'error')
        return
      }

      // Check the recipient's active calls before starting: if they are already in
      // calling / ringing / ongoing, don't disrupt them or create a new call.
      const { data: busyRows } = await supabase
        .from('calls')
        .select('id')
        .or(`caller_id.eq.${remoteUserId},receiver_id.eq.${remoteUserId}`)
        .in('status', ['calling', 'ringing', 'ongoing'])
        .limit(1)
      if (busyRows && busyRows.length > 0) {
        const other = summariesRef.current.find((s) => s.other?.id === remoteUserId)?.other
        const recipientName = other?.display_name || other?.email?.split('@')[0] || 'This user'
        void signal(remoteUserId, {
          type: 'call_busy',
          callId: crypto.randomUUID(),
          callType,
          conversationId: convId,
          callerName: myNameRef.current,
          reason: 'waiting',
        })
        notify(
          `${recipientName} is already in another call. Please wait or try again later.`,
          'error',
        )
        return
      }

      const callId = crypto.randomUUID()
      const logType = toLogType(callType)

      // Set global call state immediately on tap so the overlay opens with no delay,
      // then mirror call_id into the URL (callStatus = 'calling').
      updateCall({
        status: 'ringing',
        callType,
        callId,
        conversationId: convId,
        remoteUserId,
        direction: 'outgoing',
        muted: false,
        cameraOn: callType === 'video',
        // Laptop: speaker ON by default. Mobile: voice = earpiece (OFF), video = loudspeaker (ON).
        audioOutputMode: defaultAudioOutputMode(callType),
        speakerOn: defaultAudioOutputMode(callType) !== 'earpiece',
        answered: false,
        facingMode: 'user',
        startedAt: null,
        elapsed: 0,
      })
      syncCallIdToUrl(callId)
      // User gesture: unlock ringtone/audio and start remote playback as soon as media arrives.
      unlockAudio()
      void playRemoteMedia()
      void refreshAudioOutputs()
      void applyAudioOutput(defaultAudioOutputMode(callType), bluetoothDeviceIdRef.current)

      // Persist the call row so the receiver's Answer/Reject can update it reliably
      const { error: insertError } = await supabase.from('calls').insert({
        id: callId,
        conversation_id: convId,
        caller_id: me,
        receiver_id: remoteUserId,
        call_type: logType,
        status: 'calling',
        started_at: new Date().toISOString(),
      })
      if (insertError) {
        console.error('calls insert', insertError)
        notify('Could not start call', 'error')
        cleanup()
        return
      }
      // User hung up before the row was created — remove the orphaned calling row
      if (readCall()?.callId !== callId) {
        void supabase.from('calls').delete().eq('id', callId)
        return
      }

      // Notify receiver on their exact channel call:${receiverId}
      void signal(remoteUserId, {
        type: 'incoming_call',
        callId,
        callType,
        conversationId: convId,
        callerName: myNameRef.current,
      })
      void updateCallRecord(callId, 'ringing')

      // Unanswered after 30 seconds -> missed
      ringTimer.current = window.setTimeout(() => {
        finishCall('missed', 'No answer')
      }, 30000)
    },
    [
      me,
      resolveConversationId,
      readCall,
      updateCall,
      cleanup,
      signal,
      updateCallRecord,
      finishCall,
      notify,
      refreshAudioOutputs,
    ],
  )

  /** Opens an active/ongoing call from Call History by its call_id (?call_id=...). */
  const openCallById = useCallback(
    async (callId: string) => {
      const current = callRef.current
      if (current?.callId === callId) return
      if (current) {
        notify('You are already in a call', 'error')
        return
      }
      const { data } = await supabase
        .from('calls')
        .select(
          '*, caller:profiles!calls_caller_id_fkey(*), receiver:profiles!calls_receiver_id_fkey(*)',
        )
        .eq('id', callId)
        .maybeSingle()
      const rec = data as CallRecord | null
      if (!rec || !ACTIVE_CALL_STATUSES.includes(rec.status)) return
      if (callRef.current?.callId === callId) return
      if (callRef.current) {
        notify('You are already in a call', 'error')
        return
      }
      const remoteUserId = rec.caller_id === me ? rec.receiver_id : rec.caller_id
      const remoteProfile = rec.caller_id === me ? rec.receiver : rec.caller
      if (remoteProfile) {
        setRemoteProfileName(
          remoteProfile.display_name || remoteProfile.email?.split('@')[0] || 'NarsiTalk user',
        )
      }
      const answered = rec.status === 'ongoing'
      const startedAt = answered ? new Date(rec.answered_at || rec.started_at).getTime() : null
      updateCall({
        status: answered ? 'active' : 'ringing',
        callType: fromLogType(rec.call_type),
        callId: rec.id,
        conversationId: rec.conversation_id,
        remoteUserId,
        direction: rec.caller_id === me ? 'outgoing' : 'incoming',
        muted: false,
        cameraOn: rec.call_type === 'video',
        audioOutputMode: defaultAudioOutputMode(fromLogType(rec.call_type)),
        speakerOn: defaultAudioOutputMode(fromLogType(rec.call_type)) !== 'earpiece',
        answered,
        facingMode: 'user',
        startedAt,
        elapsed: startedAt ? Math.floor((Date.now() - startedAt) / 1000) : 0,
      })
      syncCallIdToUrl(callId)
      if (answered) {
        startDuration(startedAt || Date.now())
        handleCallAnswered(
          {
            status: 'active',
            callType: fromLogType(rec.call_type),
            callId: rec.id,
            conversationId: rec.conversation_id,
            remoteUserId,
            direction: rec.caller_id === me ? 'outgoing' : 'incoming',
            muted: false,
            cameraOn: rec.call_type === 'video',
            audioOutputMode: defaultAudioOutputMode(fromLogType(rec.call_type)),
        speakerOn: defaultAudioOutputMode(fromLogType(rec.call_type)) !== 'earpiece',
            answered: true,
            facingMode: 'user',
            startedAt,
            elapsed: 0,
          },
          rec.answered_at || rec.started_at,
        )
      } else if (rec.caller_id === me) {
        ringTimer.current = window.setTimeout(() => finishCall('missed', 'No answer'), 30000)
      }
    },
    [me, updateCall, startDuration, handleCallAnswered, finishCall, notify],
  )

  const acceptCall = useCallback(async () => {
    const current = callRef.current
    if (!current || current.status !== 'incoming') return
    // Answering dismisses any lingering incoming-call notification immediately.
    closeIncomingCallNotification()
    // Unlock audio in the Answer tap so remote voice plays on mobile Chrome/desktop
    unlockAudio()
    void playRemoteMedia()
    // Acquire mic/camera before telling caller to send the offer (so answer has tracks)
    try {
      await ensureLocalMedia({ ...current, answered: true })
    } catch {
      notify('Microphone or camera unavailable', 'error')
    }
    await updateCallRecord(current.callId, 'ongoing')
    startDuration()
    await signal(current.remoteUserId, {
      type: 'call_answered',
      callId: current.callId,
      callType: current.callType,
      conversationId: current.conversationId,
    })
  }, [updateCallRecord, startDuration, signal, ensureLocalMedia, notify])

  const rejectCall = useCallback(() => {
    const current = callRef.current
    if (!current) return
    void updateCallRecord(current.callId, 'rejected', { ended: true })
    void signal(current.remoteUserId, {
      type: 'call_rejected',
      callId: current.callId,
      callType: current.callType,
      conversationId: current.conversationId,
      reason: 'declined',
      status: 'rejected',
    })
    void signal(current.remoteUserId, {
      type: 'CALL_REJECT',
      callId: current.callId,
      callType: current.callType,
      conversationId: current.conversationId,
      reason: 'declined',
      status: 'rejected',
    })
    cleanup()
  }, [updateCallRecord, signal, cleanup])

  const toggleMute = useCallback(() => {
    const audio = localRef.current?.getAudioTracks()[0]
    if (audio) {
      audio.enabled = !audio.enabled
      updateCall({ muted: !audio.enabled })
    } else {
      updateCall({ muted: !callRef.current?.muted })
    }
  }, [updateCall])


  /** Ensures the active local stream has an enabled video track for a video upgrade. */
  const ensureVideoTrack = useCallback(async () => {
    const current = callRef.current
    if (!current) return null
    let local = localRef.current
    if (!local) {
      local = await buildLocalMedia('video', current.facingMode)
    }
    let videoTrack = local.getVideoTracks()[0]
    if (!videoTrack) {
      const videoStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: current.facingMode,
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      })
      videoTrack = videoStream.getVideoTracks()[0]
      if (!videoTrack) return null
      local.addTrack(videoTrack)
    }
    videoTrack.enabled = true
    setLocalStream(new MediaStream(local.getTracks()))
    return local
  }, [buildLocalMedia])

  /** Ask the other person before turning on either camera in a connected voice call. */
  const switchToVideo = useCallback(async () => {
    const current = callRef.current
    if (!current || current.status !== 'active' || current.callType !== 'audio') return
    await signal(current.remoteUserId, {
      type: 'video_upgrade_request',
      callId: current.callId,
      callType: 'audio',
      conversationId: current.conversationId,
      callerName: myNameRef.current,
    })
    notify('Waiting for the other person to accept video...', 'info')
  }, [signal, notify])

  /** Called by the requester once the other person accepts the video upgrade. */
  const completeVideoUpgradeAsRequester = useCallback(async () => {
    const current = callRef.current
    if (!current || current.status !== 'active') return
    try {
      const stream = await ensureVideoTrack()
      const pc = await createPeer(current.remoteUserId, current.callId, 'video')
      if (stream) attachLocalTracks(pc, stream)
      updateCall({
        callType: 'video',
        cameraOn: true,
        audioOutputMode: 'speaker',
        speakerOn: true,
      })
      void applyAudioOutput('speaker', bluetoothDeviceIdRef.current)
      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)
      await signal(current.remoteUserId, {
        type: 'CALL_OFFER',
        callId: current.callId,
        callType: 'video',
        conversationId: current.conversationId,
        sdp: pc.localDescription?.toJSON() || offer,
      })
      notify('Switched to video call', 'info')
    } catch (err) {
      console.error('completeVideoUpgradeAsRequester', err)
      notify('Camera unavailable', 'error')
    }
  }, [ensureVideoTrack, createPeer, attachLocalTracks, updateCall, signal, notify])

  /** Receiver accepts the video upgrade prompt: enable local camera and notify requester. */
  const acceptVideoUpgrade = useCallback(async () => {
    const request = videoUpgradeRef.current
    const current = callRef.current
    if (!request || !current || current.status !== 'active' || current.callType !== 'audio') return
    setVideoUpgradeRequest(null)
    videoUpgradeRef.current = null
    await signal(request.userId, {
      type: 'video_upgrade_accepted',
      callId: current.callId,
      callType: 'video',
      conversationId: current.conversationId,
    })
    try {
      const stream = await ensureVideoTrack()
      const pc = await createPeer(current.remoteUserId, current.callId, 'video')
      if (stream) attachLocalTracks(pc, stream)
      updateCall({
        callType: 'video',
        cameraOn: true,
        audioOutputMode: 'speaker',
        speakerOn: true,
      })
      void applyAudioOutput('speaker', bluetoothDeviceIdRef.current)
      notify('Switched to video call', 'info')
    } catch (err) {
      console.error('acceptVideoUpgrade', err)
      notify('Camera unavailable', 'error')
    }
  }, [signal, ensureVideoTrack, createPeer, attachLocalTracks, updateCall, notify])

  /** Receiver declines the video upgrade prompt: stay in the voice call. */
  const declineVideoUpgrade = useCallback(() => {
    const request = videoUpgradeRef.current
    const current = callRef.current
    if (!request || !current) return
    setVideoUpgradeRequest(null)
    videoUpgradeRef.current = null
    void signal(request.userId, {
      type: 'video_upgrade_declined',
      callId: current.callId,
      callType: 'audio',
      conversationId: current.conversationId,
    })
  }, [signal])

  const toggleCamera = useCallback(async () => {
    const video = localRef.current?.getVideoTracks()[0]
    if (video) {
      video.enabled = !video.enabled
      updateCall({ cameraOn: video.enabled })
      return
    }
    await switchToVideo()
  }, [updateCall, switchToVideo])

  const switchCamera = useCallback(async () => {
    const current = callRef.current
    const pc = pcRef.current
    const local = localRef.current
    if (!current || !pc || !local) return
    const nextFacing: 'user' | 'environment' =
      current.facingMode === 'user' ? 'environment' : 'user'

    // 1 & 2: Toggle facingMode and STOP the old local video track FIRST so the
    // mobile camera hardware is released before requesting the other camera.
    const oldVideoTrack = local.getVideoTracks()[0]
    if (oldVideoTrack) {
      oldVideoTrack.stop()
      local.removeTrack(oldVideoTrack)
    }

    // 3: Request the exact new camera; fall back to ideal for single-webcam laptops.
    let newStream: MediaStream
    try {
      try {
        newStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { exact: nextFacing } },
        })
      } catch (err) {
        if (err instanceof DOMException && err.name === 'OverconstrainedError') {
          newStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: nextFacing } },
          })
        } else {
          throw err
        }
      }
    } catch (err) {
      console.error('switchCamera', err)
      notify('Could not switch camera', 'error')
      return
    }

    const newVideoTrack = newStream.getVideoTracks()[0]
    if (!newVideoTrack) {
      notify('Could not switch camera', 'error')
      return
    }
    newVideoTrack.enabled = true

    // 4: Replace the active sender's track (no createOffer / renegotiation).
    const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video')
    if (videoSender) {
      await videoSender.replaceTrack(newVideoTrack)
    } else {
      pc.addTrack(newVideoTrack, newStream)
    }

    // 5: Fresh stream with existing audio track(s) + new video track; update preview immediately.
    const updatedStream = new MediaStream([...local.getAudioTracks(), newVideoTrack])
    localRef.current = updatedStream
    setLocalStream(updatedStream)
    if (localVideoEl.current) {
      localVideoEl.current.srcObject = updatedStream
      void localVideoEl.current.play().catch(() => {
        // Autoplay of muted local preview may be blocked; srcObject is still attached.
      })
    }
    newStream.getVideoTracks().forEach((t) => {
      if (t !== newVideoTrack) t.stop()
    })

    // 6: CallOverlay mirrors local video only when facingMode === 'user'.
    updateCall({ facingMode: nextFacing, cameraOn: true, callType: 'video' })
  }, [updateCall, notify])

  const switchCallType = useCallback(async () => {
    const current = callRef.current
    if (!current) return
    if (current.callType === 'audio') {
      await switchToVideo()
      return
    }
    const video = localRef.current?.getVideoTracks()[0]
    if (video) video.enabled = false
    updateCall({ callType: 'audio', cameraOn: false })
    if (pcRef.current) {
      const local = localRef.current
      if (local) attachLocalTracks(pcRef.current, local)
      const offer = await pcRef.current.createOffer()
      await pcRef.current.setLocalDescription(offer)
      await signal(current.remoteUserId, {
        type: 'CALL_OFFER',
        callId: current.callId,
        callType: 'audio',
        conversationId: current.conversationId,
        sdp: pcRef.current.localDescription?.toJSON() || offer,
      })
    }
  }, [switchToVideo, updateCall, signal, attachLocalTracks])

  // Global listener in the app root: supabase.channel(`call:${currentUser.id}`)
  useEffect(() => {
    if (!me) return
    const outbound = outboundChannels.current
    const channel = supabase.channel(`call:${me}`)

    channel
      .on('broadcast', { event: 'incoming_call' }, ({ payload }) => {
        const sig = payload as CallSignal
        if (sig.from === me || !sig.callId) return
        const current = callRef.current
        if (current && current.callId === sig.callId) return
        if (current) {
          // Busy with an ongoing call: tell the new caller without disrupting this call.
          void signal(sig.from, {
            type: 'call_busy',
            callId: sig.callId,
            callType: sig.callType,
            conversationId: sig.conversationId,
            callerName: myNameRef.current,
            reason: 'busy',
          })
          notify(`${sig.callerName || 'Someone'} is calling (waiting)`, 'info')
          return
        }
        if (sig.callerName) setRemoteProfileName(sig.callerName)
        incomingDbHandled.current.add(sig.callId)
        notifyIncomingCall(
          sig.callerName || remoteProfileNameRef.current || 'Someone',
          sig.callType,
          sig.callId,
        )
        updateCall({
          status: 'incoming',
          callType: sig.callType,
          callId: sig.callId,
          conversationId: sig.conversationId || resolveConversationId(sig.from),
          remoteUserId: sig.from,
          direction: 'incoming',
          muted: false,
          cameraOn: sig.callType === 'video',
          audioOutputMode: defaultAudioOutputMode(sig.callType),
          speakerOn: defaultAudioOutputMode(sig.callType) !== 'earpiece',
          answered: false,
          facingMode: 'user',
          startedAt: null,
          elapsed: 0,
        })
        syncCallIdToUrl(sig.callId)
      })
      .on('broadcast', { event: 'CALL_OFFER' }, ({ payload }) => {
        const sig = payload as CallSignal
        if (sig.from === me || !sig.callId) return
        const current = callRef.current
        if (current && current.callId === sig.callId) {
          if (current.status === 'active' || current.status === 'incoming') {
            offerRef.current = sig.sdp || null
            if (current.status === 'active') {
              void (async () => {
                try {
                  // Ensure local mic/camera exist BEFORE attaching tracks and answering.
                  const local = await ensureLocalMedia(current)
                  if (!local) return
                  const pc = await createPeer(sig.from, sig.callId, sig.callType)
                  attachLocalTracks(pc, local)
                  if (sig.sdp) {
                    await pc.setRemoteDescription(sig.sdp)
                    await flushIce()
                    void playRemoteMedia()
                    if (pc.signalingState === 'have-remote-offer') {
                      const answer = await pc.createAnswer()
                      await pc.setLocalDescription(answer)
                      await signal(sig.from, {
                        type: 'CALL_ANSWER',
                        callId: sig.callId,
                        callType: current.callType,
                        sdp: pc.localDescription?.toJSON() || answer,
                      })
                    }
                  }
                  updateCall({ callType: sig.callType, cameraOn: sig.callType === 'video' })
                } catch (err) {
                  console.warn('CALL_OFFER handling', err)
                }
              })()
            } else {
              updateCall({ callType: sig.callType, cameraOn: sig.callType === 'video' })
            }
            return
          }
        }
        if (current) {
          void signal(sig.from, {
            type: 'call_busy',
            callId: sig.callId,
            callType: sig.callType,
            conversationId: sig.conversationId,
            callerName: myNameRef.current,
            reason: 'busy',
          })
          return
        }
        offerRef.current = sig.sdp || null
        notifyIncomingCall(
          sig.callerName || remoteProfileNameRef.current || 'Someone',
          sig.callType,
          sig.callId,
        )
        updateCall({
          status: 'incoming',
          callType: sig.callType,
          callId: sig.callId,
          conversationId: sig.conversationId || resolveConversationId(sig.from),
          remoteUserId: sig.from,
          direction: 'incoming',
          muted: false,
          cameraOn: sig.callType === 'video',
          audioOutputMode: defaultAudioOutputMode(sig.callType),
          speakerOn: defaultAudioOutputMode(sig.callType) !== 'earpiece',
          answered: false,
          facingMode: 'user',
          startedAt: null,
          elapsed: 0,
        })
        syncCallIdToUrl(sig.callId)
      })
      .on('broadcast', { event: 'CALL_ANSWER' }, ({ payload }) => {
        const sig = payload as CallSignal
        const current = callRef.current
        if (!current || current.remoteUserId !== sig?.from || current.callId !== sig?.callId) return
        if (current.status !== 'ringing' && current.status !== 'active') return
        if (sig.sdp) {
          void (async () => {
            const pc = pcRef.current
            if (!pc) return
            await pc.setRemoteDescription(sig.sdp!)
            await flushIce()
          })()
        }
        handleCallAnswered(current)
      })
      .on('broadcast', { event: 'call_answered' }, ({ payload }) => {
        const sig = payload as CallSignal
        const current = callRef.current
        if (!current || current.remoteUserId !== sig?.from || current.callId !== sig?.callId) return
        if (current.status !== 'ringing' && current.status !== 'active') return
        handleCallAnswered(current)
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
          pendingIceCandidatesRef.current.push(sig.candidate)
        }
      })
      .on('broadcast', { event: 'ice_candidate' }, ({ payload }) => {
        const sig = payload as CallSignal
        const current = callRef.current
        if (!current || current.remoteUserId !== sig?.from || current.callId !== sig?.callId) return
        if (!sig.candidate) return
        const pc = pcRef.current
        if (pc?.remoteDescription) {
          void pc.addIceCandidate(sig.candidate).catch(() => undefined)
        } else {
          pendingIceCandidatesRef.current.push(sig.candidate)
        }
      })
      .on('broadcast', { event: 'call_rejected' }, ({ payload }) => {
        const sig = payload as CallSignal
        const current = callRef.current
        if (!current || current.remoteUserId !== sig?.from || current.callId !== sig?.callId) return
        cleanup()
        notify(sig.reason === 'busy' ? 'User is busy' : 'Call declined', 'info')
      })
      .on('broadcast', { event: 'CALL_REJECT' }, ({ payload }) => {
        const sig = payload as CallSignal
        const current = callRef.current
        if (!current || current.remoteUserId !== sig?.from || current.callId !== sig?.callId) return
        cleanup()
        notify(sig.reason === 'busy' ? 'User is busy' : 'Call declined', 'info')
      })
      .on('broadcast', { event: 'end_call' }, ({ payload }) => {
        const sig = payload as CallSignal
        const current = callRef.current
        if (!current || current.remoteUserId !== sig?.from || current.callId !== sig?.callId) return
        if (sig.status === 'missed' && current.direction === 'incoming') {
          alertMissedCall({
            callId: current.callId,
            conversationId: current.conversationId,
            callType: toLogType(current.callType),
            callerName: sig.callerName || remoteProfileNameRef.current || myNameRef.current,
          })
        } else if (sig.status === 'rejected') {
          notify('Call declined', 'info')
        } else {
          notify('Call ended', 'info')
        }
        cleanup()
      })
      .on('broadcast', { event: 'CALL_END' }, ({ payload }) => {
        const sig = payload as CallSignal
        const current = callRef.current
        if (!current || current.remoteUserId !== sig?.from || current.callId !== sig?.callId) return
        if (sig.status === 'missed' && current.direction === 'incoming') {
          alertMissedCall({
            callId: current.callId,
            conversationId: current.conversationId,
            callType: toLogType(current.callType),
            callerName: sig.callerName || remoteProfileNameRef.current || myNameRef.current,
          })
        } else {
          notify('Call ended', 'info')
        }
        cleanup()
      })
      .on('broadcast', { event: 'switch_to_video' }, ({ payload }) => {
        const sig = payload as CallSignal
        const current = callRef.current
        if (!current || current.remoteUserId !== sig?.from || current.callId !== sig?.callId) return
        if (current.status !== 'incoming' && current.status !== 'active') return
        updateCall({ callType: 'video', cameraOn: true })
        notify('Switched to video call', 'info')
        void (async () => {
          const pc = pcRef.current
          if (!pc || !navigator.mediaDevices?.getUserMedia) return
          try {
            const existing = localRef.current?.getVideoTracks()[0]
            if (!existing) {
              const stream = await navigator.mediaDevices.getUserMedia({ video: true })
              const track = stream.getVideoTracks()[0]
              localRef.current?.addTrack(track)
              const local = localRef.current || stream
              attachLocalTracks(pc, local)
              setLocalStream(new MediaStream(local.getTracks()))
            } else {
              existing.enabled = true
              const local = localRef.current
              if (local) attachLocalTracks(pc, local)
            }
            const offer = await pc.createOffer()
            await pc.setLocalDescription(offer)
            await signal(sig.from, {
              type: 'CALL_OFFER',
              callId: sig.callId,
              callType: 'video',
              conversationId: current.conversationId,
              sdp: pc.localDescription?.toJSON() || offer,
            })
          } catch {
            // Camera permission denied; UI still switches to video mode
          }
        })()
      })
      .on('broadcast', { event: 'video_upgrade_request' }, ({ payload }) => {
        const sig = payload as CallSignal
        const current = callRef.current
        if (!current || current.remoteUserId !== sig?.from || current.callId !== sig?.callId) return
        if (current.status !== 'active' || current.callType !== 'audio') return
        videoUpgradeRef.current = {
          userId: sig.from,
          name: sig.callerName || remoteProfileNameRef.current || 'Caller',
        }
        setVideoUpgradeRequest(videoUpgradeRef.current)
      })
      .on('broadcast', { event: 'video_upgrade_accepted' }, ({ payload }) => {
        const sig = payload as CallSignal
        const current = callRef.current
        if (!current || current.remoteUserId !== sig?.from || current.callId !== sig?.callId) return
        if (current.status !== 'active' || current.callType !== 'audio') return
        void completeVideoUpgradeAsRequester()
      })
      .on('broadcast', { event: 'video_upgrade_declined' }, ({ payload }) => {
        const sig = payload as CallSignal
        const current = callRef.current
        if (!current || current.remoteUserId !== sig?.from || current.callId !== sig?.callId) return
        if (current.status !== 'active' || current.callType !== 'audio') return
        notify('Video call declined — staying in voice call', 'info')
      })
      .on('broadcast', { event: 'call_busy' }, ({ payload }) => {
        const sig = payload as CallSignal
        const current = callRef.current
        if (sig.reason === 'waiting') {
          // Recipient was busy with another call; show a subtle call-waiting toast
          // without touching the ongoing call.
          if (current) notify(`${sig.callerName || 'Someone'} is calling (waiting)`, 'info')
          return
        }
        if (current?.callId === sig.callId && current.direction === 'outgoing') {
          void updateCallRecord(sig.callId, 'rejected', { ended: true })
          cleanup()
          notify(
            `${sig.callerName || remoteProfileNameRef.current || 'User'} is already in another call. Please wait or try again later.`,
            'error',
          )
        }
      })
      .subscribe()

    return () => {
      cleanup()
      supabase.removeChannel(channel)
      outbound.forEach(({ channel: ch }) => supabase.removeChannel(ch))
      outbound.clear()
    }
  }, [
    me,
    cleanup,
    flushIce,
    signal,
    updateCall,
    updateCallRecord,
    createPeer,
    ensureLocalMedia,
    attachLocalTracks,
    resolveConversationId,
    handleCallAnswered,
    completeVideoUpgradeAsRequester,
    alertMissedCall,
    notify,
  ])

  // Database-backed sync of call lifecycle (both participants see every status change,
  // and incoming calls still appear even if a Broadcast packet is dropped)
  useEffect(() => {
    if (!me) return
    let cancelled = false

    const handleRow = async (rec: CallRecord) => {
      const current = callRef.current
      if (
        rec.receiver_id === me &&
        (rec.status === 'calling' || rec.status === 'ringing') &&
        (!current || current.callId !== rec.id) &&
        !incomingDbHandled.current.has(rec.id)
      ) {
        if (current) {
          incomingDbHandled.current.add(rec.id)
          void signal(rec.caller_id, {
            type: 'call_busy',
            callId: rec.id,
            callType: fromLogType(rec.call_type),
            conversationId: rec.conversation_id,
            callerName: myNameRef.current,
            reason: 'busy',
          })
          const caller = await getProfile(rec.caller_id)
          notify(
            `${caller?.display_name || caller?.email?.split('@')[0] || 'Someone'} is calling (waiting)`,
            'info',
          )
          return
        }
        incomingDbHandled.current.add(rec.id)
        const caller = await getProfile(rec.caller_id)
        if (cancelled || callRef.current) return
        const callerName = caller?.display_name || caller?.email?.split('@')[0] || 'NarsiTalk user'
        setRemoteProfileName(callerName)
        notifyIncomingCall(callerName, fromLogType(rec.call_type), rec.id)
        updateCall({
          status: 'incoming',
          callType: fromLogType(rec.call_type),
          callId: rec.id,
          conversationId: rec.conversation_id,
          remoteUserId: rec.caller_id,
          direction: 'incoming',
          muted: false,
          cameraOn: rec.call_type === 'video',
          audioOutputMode: defaultAudioOutputMode(fromLogType(rec.call_type)),
        speakerOn: defaultAudioOutputMode(fromLogType(rec.call_type)) !== 'earpiece',
          answered: false,
          facingMode: 'user',
          startedAt: null,
          elapsed: 0,
        })
        syncCallIdToUrl(rec.id)
        return
      }

      if (!current || current.callId !== rec.id) return
      if (rec.status === 'ongoing' && !current.answered) {
        handleCallAnswered(current, rec.answered_at || undefined)
      } else if (rec.status === 'rejected' || rec.status === 'missed' || rec.status === 'ended') {
        if (rec.status === 'missed' && current.direction === 'incoming') {
          const caller = await getProfile(rec.caller_id)
          alertMissedCall({
            callId: rec.id,
            conversationId: rec.conversation_id,
            callType: rec.call_type,
            callerName: caller?.display_name || caller?.email?.split('@')[0] || 'NarsiTalk user',
          })
        } else {
          notify(
            rec.status === 'rejected'
              ? 'Call declined'
              : rec.status === 'ended'
                ? 'Call ended'
                : 'No answer',
            'info',
          )
        }
        cleanup()
      }
    }

    void supabase
      .from('calls')
      .select('*')
      .or(`caller_id.eq.${me},receiver_id.eq.${me}`)
      .in('status', ['calling', 'ringing', 'ongoing'])
      .order('started_at', { ascending: false })
      .limit(20)
      .then(({ data }) => {
        if (!cancelled && data) {
          for (const row of (data as unknown as CallRecord[]).reverse()) void handleRow(row)
        }
      })

    const channel = supabase
      .channel(`call-db-sync:${me}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calls' }, ({ new: row }) => {
        if (row) void handleRow(row as CallRecord)
      })
      .subscribe()

    return () => {
      cancelled = true
      supabase.removeChannel(channel)
    }
  }, [me, getProfile, updateCall, updateCallRecord, signal, handleCallAnswered, alertMissedCall, cleanup, notify])

  // Load missed calls for the receiver + live updates (unread badge, toast, system pill)
  useEffect(() => {
    if (!me) return
    let cancelled = false
    let timer: number | null = null
    const load = async () => {
      const { data } = await supabase
        .from('calls')
        .select(
          '*, caller:profiles!calls_caller_id_fkey(*), receiver:profiles!calls_receiver_id_fkey(*)',
        )
        .eq('receiver_id', me)
        .eq('status', 'missed')
        .order('started_at', { ascending: false })
        .limit(100)
      if (cancelled || !data) return
      const rows = data as unknown as CallRecord[]
      setMissedCalls(rows)
      for (const r of rows) {
        alertMissedCall({
          callId: r.id,
          conversationId: r.conversation_id,
          callType: r.call_type,
          callerName: r.caller?.display_name || r.caller?.email?.split('@')[0] || 'NarsiTalk user',
          showToast: false,
        })
      }
    }
    void load()
    const schedule = () => {
      if (timer) window.clearTimeout(timer)
      timer = window.setTimeout(() => void load(), 120)
    }
    const channel = supabase
      .channel(`missed-calls:${me}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calls' }, ({ new: row }) => {
        const rec = row as CallRecord | undefined
        if (rec?.receiver_id === me && rec.status === 'missed') {
          void (async () => {
            const caller = await getProfile(rec.caller_id)
            alertMissedCall({
              callId: rec.id,
              conversationId: rec.conversation_id,
              callType: rec.call_type,
              callerName: caller?.display_name || caller?.email?.split('@')[0] || 'NarsiTalk user',
            })
          })()
        }
        schedule()
      })
      .subscribe()
    return () => {
      cancelled = true
      if (timer) window.clearTimeout(timer)
      supabase.removeChannel(channel)
    }
  }, [me, getProfile, alertMissedCall])

  const unseenMissedCount = useMemo(
    () => missedCalls.filter((r) => !seenMissedIds.has(r.id)).length,
    [missedCalls, seenMissedIds],
  )

  const markMissedCallsSeen = useCallback(() => {
    setSeenMissedIds((prev) => {
      const next = new Set(prev)
      missedCalls.forEach((r) => next.add(r.id))
      try {
        localStorage.setItem(`narsitalk-seen-missed:${me || ''}`, JSON.stringify([...next]))
      } catch {
        // ignore storage errors
      }
      return next
    })
  }, [missedCalls, me])

  // Resolve remote profile for display
  useEffect(() => {
    if (!call?.remoteUserId) return
    void getProfile(call.remoteUserId).then((p) => {
      setRemoteProfileName(p?.display_name || p?.email?.split('@')[0] || 'Unknown caller')
    })
  }, [call?.remoteUserId, getProfile])

  const audioOutputMode: AudioOutputMode =
    call?.audioOutputMode || defaultAudioOutputMode(call?.callType || 'audio')
  const isBluetoothConnected = Boolean(bluetoothDeviceId)

  const value: CallValue = {
    call,
    activeCall: call,
    activeCallId: call?.callId ?? null,
    incomingCall: call?.direction === 'incoming' ? call : null,
    callStatus,
    localStream,
    remoteStream,
    remoteProfileName,
    startCall,
    openCallById,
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
    switchCallType,
    videoUpgradeRequest,
    acceptVideoUpgrade,
    declineVideoUpgrade,
    unseenMissedCount,
    markMissedCallsSeen,
  }

  return <CallContext.Provider value={value}>{children}</CallContext.Provider>
}

export function useCall(): CallValue {
  const ctx = useContext(CallContext)
  if (!ctx) throw new Error('useCall must be used inside CallProvider')
  return ctx
}



