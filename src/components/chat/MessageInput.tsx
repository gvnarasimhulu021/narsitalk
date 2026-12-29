import { useEffect, useRef, useState } from 'react'
import imageCompression from 'browser-image-compression'
import {
  ArrowUp,
  Camera,
  FileImage,
  Hd,
  ImagePlus,
  Lock,
  MapPin,
  Mic,
  Reply,
  Smile,
  Trash2,
  X,
} from 'lucide-react'
import type { Message } from '../../lib/types'
import { cn, displayName } from '../../lib/utils'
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

const EMOJIS = ['😊', '😂', '❤️', '👍', '🙏', '😮', '🔥', '✨', '🎉', '😍', '🤔', '👏']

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
  const [hd, setHd] = useState(false)
  const [viewOnce, setViewOnce] = useState(false)
  const [busy, setBusy] = useState(false)
  const [showEmoji, setShowEmoji] = useState(false)
  const [recording, setRecording] = useState(false)
  const [recordSeconds, setRecordSeconds] = useState(0)
  const [showFormatHint, setShowFormatHint] = useState(false)

  const fileRef = useRef<HTMLInputElement | null>(null)
  const cameraRef = useRef<HTMLInputElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const streamRef = useRef<MediaStream | null>(null)
  const recordTimer = useRef<number | null>(null)
  const recordSecondsRef = useRef(0)
  const idleTimer = useRef<number | null>(null)

  const editingId = editing?.id
  const editingBody = editing?.body
  const replyingId = replyingTo?.id

  useEffect(() => {
    if (editingId && editingBody != null) {
      setText(editingBody)
      window.setTimeout(() => textareaRef.current?.focus(), 60)
    }
  }, [editingId, editingBody])

  useEffect(() => {
    if (replyingId) textareaRef.current?.focus()
  }, [replyingId])

  useEffect(() => {
    return () => {
      if (recordTimer.current) window.clearInterval(recordTimer.current)
      if (idleTimer.current) window.clearInterval(idleTimer.current)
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
    textareaRef.current?.focus()
  }

  const sendImage = async (file?: File) => {
    if (!file || !profile?.id || busy) return
    if (!file.type.startsWith('image/')) {
      notify('Please select an image file', 'error')
      return
    }
    setBusy(true)
    try {
      let output: Blob = file
      if (!hd) {
        output = await imageCompression(file, {
          maxSizeMB: 1,
          maxWidthOrHeight: 1080,
          useWebWorker: true,
          initialQuality: 0.7,
        })
      }
      const ext = (file.name.split('.').pop() || file.type.split('/')[1] || 'jpg').toLowerCase()
      const { path, size } = await uploadMedia(profile.id, 'images', output, ext, output.type || file.type)
      const caption = text.trim()
      await sendMessage({
        conversationId,
        body: caption,
        mediaPath: path,
        mediaType: 'image',
        fileSizeBytes: size,
        isHd: hd,
        isViewOnce: viewOnce,
        replyToId: replyingTo?.id || null,
      })
      setText('')
      setViewOnce(false)
      onCancelReply()
    } catch (err) {
      console.error('sendImage', err)
      notify('Could not upload image', 'error')
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
      if (cameraRef.current) cameraRef.current.value = ''
    }
  }

  const shareLocation = () => {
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
      recordSecondsRef.current = 0
      setRecordSeconds(0)
      setRecording(true)
      recordTimer.current = window.setInterval(() => {
        recordSecondsRef.current += 1
        setRecordSeconds(recordSecondsRef.current)
        if (recordSecondsRef.current >= 300) void stopRecording(true)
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

      {showFormatHint && (
        <div className="mx-1 mb-2 flex flex-wrap items-center gap-3 rounded-xl border border-theme surface-2 px-3 py-2 text-[11px] text-muted">
          <span><b>*bold*</b></span>
          <span><i>_italics_</i></span>
          <span><s>~strike~</s></span>
          <button onClick={() => setShowFormatHint(false)} className="ml-auto text-violet-400">Done</button>
        </div>
      )}

      {/* Option chips */}
      {(hd || viewOnce) && !recording && (
        <div className="mb-2 flex items-center gap-2 px-1">
          {viewOnce && (
            <span className="flex items-center gap-1.5 rounded-full bg-violet-500/20 px-2.5 py-1 text-[11px] font-medium text-violet-300">
              <Lock className="h-3 w-3" /> View once
              <button onClick={() => setViewOnce(false)} aria-label="Disable view once">
                <X className="h-3 w-3" />
              </button>
            </span>
          )}
          {hd && (
            <span className="flex items-center gap-1.5 rounded-full bg-violet-500/20 px-2.5 py-1 text-[11px] font-medium text-violet-300">
              <Hd className="h-3 w-3" /> HD quality
              <button onClick={() => setHd(false)} aria-label="Disable HD">
                <X className="h-3 w-3" />
              </button>
            </span>
          )}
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
            className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-purple text-white shadow-lg"
            aria-label="Send voice note"
          >
            <ArrowUp className="h-5 w-5" />
          </button>
        </div>
      ) : (
        <div className="flex items-end gap-1.5 sm:gap-2">
          <div className="relative flex items-center">
            <button
              type="button"
              onClick={() => setShowEmoji((v) => !v)}
              className="rounded-full p-2.5 text-muted transition hover-theme hover:text-violet-400"
              aria-label="Emoji"
            >
              <Smile className="h-5 w-5" />
            </button>
            {showEmoji && (
              <div className="absolute bottom-12 left-0 z-30 grid w-56 grid-cols-6 gap-1 rounded-2xl border border-theme surface p-2 shadow-2xl animate-pop-in">
                {EMOJIS.map((e) => (
                  <button
                    key={e}
                    onClick={() => {
                      handleTextChange(text + e)
                      setShowEmoji(false)
                      textareaRef.current?.focus()
                    }}
                    className="rounded-lg p-1.5 text-xl transition hover-theme"
                  >
                    {e}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className="rounded-full p-2.5 text-muted transition hover-theme hover:text-violet-400 disabled:opacity-40"
            title="Attach image (standard compression)"
            aria-label="Attach image"
          >
            <ImagePlus className="h-5 w-5" />
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void sendImage(e.target.files?.[0])}
          />

          <button
            type="button"
            onClick={() => cameraRef.current?.click()}
            disabled={busy}
            className="hidden rounded-full p-2.5 text-muted transition hover-theme hover:text-violet-400 disabled:opacity-40 sm:block"
            title="Camera"
            aria-label="Open camera"
          >
            <Camera className="h-5 w-5" />
          </button>
          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => void sendImage(e.target.files?.[0])}
          />

          <div className="flex flex-1 flex-col rounded-2xl border border-theme surface-2 px-3 py-1.5 focus-within:border-violet-500">
            <textarea
              ref={textareaRef}
              rows={1}
              value={text}
              onChange={(e) => handleTextChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void submitText()
                }
              }}
              onBlur={() => onTyping(false)}
              placeholder={editing ? 'Edit message…' : 'Type a message…'}
              className="max-h-28 min-h-[26px] w-full resize-none bg-transparent text-sm text-main outline-none placeholder:text-muted"
            />
            <div className="flex items-center gap-1.5 pb-0.5 pt-1">
              <button
                type="button"
                onClick={() => setHd((v) => !v)}
                className={cn(
                  'flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold transition',
                  hd ? 'bg-violet-500/25 text-violet-300' : 'text-muted hover:text-violet-400',
                )}
                title="Send image in HD (skip compression)"
              >
                <Hd className="h-3.5 w-3.5" /> HD
              </button>
              <button
                type="button"
                onClick={() => setViewOnce((v) => !v)}
                className={cn(
                  'flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold transition',
                  viewOnce ? 'bg-violet-500/25 text-violet-300' : 'text-muted hover:text-violet-400',
                )}
                title="View once photo (①)"
              >
                <Lock className="h-3 w-3" /> ①
              </button>
              <button
                type="button"
                onClick={() => setShowFormatHint((v) => !v)}
                className="ml-auto text-[10px] font-semibold text-muted hover:text-violet-400"
                title="Text formatting"
              >
                Aa
              </button>
            </div>
          </div>

          {text.trim() ? (
            <button
              type="button"
              onClick={() => void submitText()}
              disabled={busy}
              aria-label="Send message"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-purple text-white shadow-lg shadow-purple-900/30 transition hover:brightness-110 active:scale-95 disabled:opacity-50"
            >
              <ArrowUp className="h-5 w-5" />
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void shareLocation()}
                disabled={busy}
                className="rounded-full p-2.5 text-muted transition hover-theme hover:text-violet-400"
                title="Share live location"
                aria-label="Share location"
              >
                <MapPin className="h-5 w-5" />
              </button>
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
            </>
          )}
        </div>
      )}
      <div className="hidden sm:flex sm:items-center sm:justify-between px-1 pt-1 text-[10px] text-muted">
        <span className="flex items-center gap-1"><FileImage className="h-3 w-3" /> Enter to send · Shift+Enter for new line</span>
        <span>*bold* · _italic_ · ~strike~</span>
      </div>
    </div>
  )
}
