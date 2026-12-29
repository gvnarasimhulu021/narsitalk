import { useEffect, useRef, useState } from 'react'
import imageCompression from 'browser-image-compression'
import {
  ArrowUp,
  FileText,
  FileVideo,
  Image as ImageIcon,
  MapPin,
  Mic,
  Paperclip,
  Reply,
  Send,
  Trash2,
  X,
} from 'lucide-react'
import type { Message } from '../../lib/types'
import { displayName } from '../../lib/utils'
import { uploadMedia } from '../../lib/storage'
import { useApp } from '../../context/AppContext'
import { useAuth } from '../../context/AuthContext'

interface MessageInputProps {
  conversationId: string
  replyingTo: Message | null
  editing: Message | null
  onCancelReply: () => void
  onCancelEdit: () => void
  onTyping: (isTyping: boolean) => void
}

const MAX_FILE_BYTES = 50 * 1024 * 1024

export function MessageInput({
  conversationId,
  replyingTo,
  editing,
  onCancelReply,
  onCancelEdit,
  onTyping,
}: MessageInputProps) {
  const { profile } = useAuth()
  const { sendMessage, editMessage, notify, profilesById } = useApp()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [attachOpen, setAttachOpen] = useState(false)
  const [recording, setRecording] = useState(false)
  const [recordSeconds, setRecordSeconds] = useState(0)

  const imageRef = useRef<HTMLInputElement | null>(null)
  const videoRef = useRef<HTMLInputElement | null>(null)
  const documentRef = useRef<HTMLInputElement | null>(null)
  const textRef = useRef<HTMLInputElement | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const streamRef = useRef<MediaStream | null>(null)
  const recordTimer = useRef<number | null>(null)
  const idleTimer = useRef<number | null>(null)

  const editingId = editing?.id
  const editingBody = editing?.body
  const replyingId = replyingTo?.id

  useEffect(() => {
    if (editingId && editingBody != null) {
      setText(editingBody)
      window.setTimeout(() => textRef.current?.focus(), 60)
    }
  }, [editingId, editingBody])

  useEffect(() => {
    if (replyingId) textRef.current?.focus()
  }, [replyingId])

  useEffect(() => {
    return () => {
      if (recordTimer.current) window.clearInterval(recordTimer.current)
      if (idleTimer.current) window.clearTimeout(idleTimer.current)
      streamRef.current?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  const handleTextChange = (value: string) => {
    setText(value)
    onTyping(Boolean(value.trim()))
    if (idleTimer.current) window.clearTimeout(idleTimer.current)
    if (value.trim()) {
      idleTimer.current = window.setTimeout(() => onTyping(false), 2200)
    }
  }

  const submitText = async () => {
    const clean = text.trim()
    if (!clean || busy) return
    if (editing) {
      setBusy(true)
      await editMessage(editing.id, clean)
      setBusy(false)
      setText('')
      onCancelEdit()
      return
    }
    setText('')
    onTyping(false)
    setBusy(true)
    await sendMessage({
      conversationId,
      body: clean,
      replyToId: replyingTo?.id || null,
    })
    setBusy(false)
    onCancelReply()
    textRef.current?.focus()
  }

  const sendImage = async (file?: File) => {
    if (!file || !profile?.id || busy) return
    if (!file.type.startsWith('image/')) {
      notify('Please select an image file', 'error')
      return
    }
    setBusy(true)
    try {
      const output = await imageCompression(file, {
        maxSizeMB: 1,
        maxWidthOrHeight: 1080,
        useWebWorker: true,
        initialQuality: 0.7,
      })
      const ext = (file.name.split('.').pop() || file.type.split('/')[1] || 'jpg').toLowerCase()
      const { path, size } = await uploadMedia(profile.id, 'images', output, ext, output.type || file.type)
      await sendMessage({
        conversationId,
        body: text.trim(),
        mediaPath: path,
        mediaType: 'image',
        fileSizeBytes: size,
        isHd: false,
        isViewOnce: false,
        replyToId: replyingTo?.id || null,
      })
      setText('')
      onCancelReply()
    } catch (err) {
      console.error('sendImage', err)
      notify('Could not upload image', 'error')
    } finally {
      setBusy(false)
      if (imageRef.current) imageRef.current.value = ''
    }
  }

  const sendFile = async (file: File | undefined, kind: 'video' | 'document') => {
    if (!file || !profile?.id || busy) return
    const expected = kind === 'video' ? 'video/' : null
    if (expected && !file.type.startsWith(expected)) {
      notify('Please select a video file', 'error')
      return
    }
    if (file.size > MAX_FILE_BYTES) {
      notify('Files must be 50 MB or smaller', 'error')
      return
    }
    setBusy(true)
    try {
      const ext = (file.name.split('.').pop() || (kind === 'video' ? 'mp4' : 'pdf')).toLowerCase()
      const { path, size } = await uploadMedia(
        profile.id,
        kind === 'video' ? 'videos' : 'documents',
        file,
        ext,
        file.type || 'application/octet-stream',
      )
      await sendMessage({
        conversationId,
        body: kind === 'document' ? file.name : text.trim(),
        mediaPath: path,
        mediaType: kind,
        fileSizeBytes: size,
        replyToId: replyingTo?.id || null,
      })
      setText('')
      onCancelReply()
    } catch (err) {
      console.error('sendFile', err)
      notify(`Could not upload ${kind}`, 'error')
    } finally {
      setBusy(false)
      if (videoRef.current) videoRef.current.value = ''
      if (documentRef.current) documentRef.current.value = ''
    }
  }

  const shareLocation = () => {
    setAttachOpen(false)
    if (!navigator.geolocation) {
      notify('Location is not supported by this browser', 'error')
      return
    }
    setBusy(true)
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude, accuracy } = pos.coords
        await sendMessage({
          conversationId,
          body: `geo:${latitude.toFixed(6)},${longitude.toFixed(6)},${Math.round(accuracy || 0)}`,
          mediaType: 'location',
          replyToId: replyingTo?.id || null,
        })
        setBusy(false)
        onCancelReply()
      },
      () => {
        setBusy(false)
        notify('Location permission denied or unavailable', 'error')
      },
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  const stopRecording = async (send: boolean) => {
    const recorder = recorderRef.current
    if (recordTimer.current) {
      window.clearInterval(recordTimer.current)
      recordTimer.current = null
    }
    setRecording(false)
    if (recorder && recorder.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        recorder.onstop = () => resolve()
        recorder.stop()
      })
    }
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null

    const blob = new Blob(chunksRef.current, { type: recorder?.mimeType || 'audio/webm' })
    chunksRef.current = []
    if (!send || blob.size < 200 || !profile?.id) return
    setBusy(true)
    try {
      const { path, size } = await uploadMedia(profile.id, 'audio', blob, 'webm', 'audio/webm')
      await sendMessage({
        conversationId,
        body: '🎤 Voice message',
        mediaPath: path,
        mediaType: 'audio',
        fileSizeBytes: size,
        replyToId: replyingTo?.id || null,
      })
      onCancelReply()
    } catch (err) {
      console.error('voice upload', err)
      notify('Could not send voice note', 'error')
    } finally {
      setBusy(false)
    }
  }

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      notify('Voice recording is not supported here', 'error')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm'
      const recorder = new MediaRecorder(stream, { mimeType })
      chunksRef.current = []
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data)
      }
      recorder.start(250)
      recorderRef.current = recorder
      setRecordSeconds(0)
      setRecording(true)
      recordTimer.current = window.setInterval(() => {
        setRecordSeconds((s) => {
          const next = s + 1
          if (next >= 300) void stopRecording(true)
          return next
        })
      }, 1000)
    } catch {
      notify('Microphone permission denied', 'error')
    }
  }

  const formatRecTime = () =>
    `${String(Math.floor(recordSeconds / 60)).padStart(2, '0')}:${String(recordSeconds % 60).padStart(2, '0')}`

  return (
    <div className="border-t border-theme surface safe-bottom px-2 pb-2 pt-2 sm:px-4 sm:pb-3">
      {/* Reply / edit preview */}
      {(replyingTo || editing) && (
        <div className="mx-1 mb-2 flex items-center gap-3 rounded-xl border-l-4 border-violet-500 surface-2 px-3 py-2 text-xs">
          <Reply className="h-4 w-4 shrink-0 text-violet-400" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-violet-400">
              {editing
                ? 'Editing message'
                : `Replying to ${replyingTo?.sender_id === profile?.id ? 'yourself' : displayName(replyingTo ? profilesById[replyingTo.sender_id] : null)}`}
            </p>
            <p className="truncate text-muted">
              {editing
                ? editing.body
                : replyingTo?.is_deleted
                  ? 'This message was deleted'
                  : replyingTo?.body || 'Media'}
            </p>
          </div>
          <button
            onClick={() => (editing ? onCancelEdit() : onCancelReply())}
            className="rounded-full p-1 text-muted hover-theme"
            aria-label="Cancel"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {recording ? (
        <div className="flex items-center gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5">
          <span className="h-3 w-3 animate-pulse rounded-full bg-rose-500" />
          <span className="text-sm font-medium text-main">Recording voice note · {formatRecTime()}</span>
          <button
            onClick={() => void stopRecording(false)}
            className="ml-auto rounded-full p-2 text-rose-400 transition hover:bg-rose-500/20"
            aria-label="Cancel recording"
          >
            <Trash2 className="h-5 w-5" />
          </button>
          <button
            onClick={() => void stopRecording(true)}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-purple text-white shadow-lg"
            aria-label="Send voice note"
          >
            <ArrowUp className="h-5 w-5" />
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          {/* Attachment button + sheet */}
          <div className="relative flex items-center">
            <button
              type="button"
              onClick={() => setAttachOpen((v) => !v)}
              disabled={busy}
              className="rounded-full p-2.5 text-muted transition hover-theme hover:text-violet-400 disabled:opacity-40"
              title="Attach"
              aria-label="Attach"
            >
              <Paperclip className="h-5 w-5" />
            </button>
            {attachOpen && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setAttachOpen(false)} />
                <div className="absolute bottom-14 left-0 z-30 w-52 overflow-hidden rounded-2xl border border-theme surface p-1.5 shadow-2xl animate-pop-in">
                  <p className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted">
                    Attach
                  </p>
                  <AttachmentOption
                    icon={<ImageIcon className="h-4 w-4" />}
                    label="Images"
                    onClick={() => {
                      setAttachOpen(false)
                      imageRef.current?.click()
                    }}
                  />
                  <AttachmentOption
                    icon={<FileVideo className="h-4 w-4" />}
                    label="Videos"
                    onClick={() => {
                      setAttachOpen(false)
                      videoRef.current?.click()
                    }}
                  />
                  <AttachmentOption
                    icon={<FileText className="h-4 w-4" />}
                    label="Documents"
                    onClick={() => {
                      setAttachOpen(false)
                      documentRef.current?.click()
                    }}
                  />
                  <AttachmentOption
                    icon={<MapPin className="h-4 w-4" />}
                    label="Location"
                    onClick={shareLocation}
                  />
                </div>
              </>
            )}
          </div>

          <input
            ref={imageRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void sendImage(e.target.files?.[0])}
          />
          <input
            ref={videoRef}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={(e) => void sendFile(e.target.files?.[0], 'video')}
          />
          <input
            ref={documentRef}
            type="file"
            className="hidden"
            onChange={(e) => void sendFile(e.target.files?.[0], 'document')}
          />

          <input
            ref={textRef}
            type="text"
            value={text}
            onChange={(e) => handleTextChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void submitText()
              }
            }}
            onBlur={() => onTyping(false)}
            placeholder={editing ? 'Edit message…' : 'Type a message...'}
            className="min-w-0 flex-1 rounded-2xl border border-theme surface-2 px-4 py-2.5 text-sm text-main outline-none placeholder:text-muted focus:border-violet-500"
          />

          {text.trim() ? (
            <button
              type="button"
              onClick={() => void submitText()}
              disabled={busy}
              aria-label="Send message"
              title="Send message"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-purple text-white shadow-lg shadow-purple-900/30 transition hover:brightness-110 active:scale-95 disabled:opacity-50"
            >
              <Send className="h-5 w-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void startRecording()}
              disabled={busy}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-purple text-white shadow-lg transition hover:brightness-110 disabled:opacity-50"
              title="Record voice note"
              aria-label="Record voice note"
            >
              <Mic className="h-5 w-5" />
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function AttachmentOption({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-main transition hover-theme"
    >
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-violet-500/15 text-violet-400">
        {icon}
      </span>
      {label}
    </button>
  )
}
