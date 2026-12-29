import { useEffect, useState } from 'react'
import { EyeOff, Loader2, ShieldAlert, X } from 'lucide-react'
import type { Message } from '../../lib/types'
import { useApp } from '../../context/AppContext'

interface ViewOnceModalProps {
  message: Message | null
  onClose: () => void
}

export function ViewOnceModal({ message, onClose }: ViewOnceModalProps) {
  const { openViewOnce } = useApp()
  const [src, setSrc] = useState<string | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!message) return
    let cancelled = false
    void openViewOnce(message).then((url) => {
      if (cancelled) {
        if (url) URL.revokeObjectURL(url)
        return
      }
      if (url) setSrc(url)
      else setError('This photo has already been opened or removed.')
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message?.id])

  useEffect(() => {
    if (!src) return
    const url = src
    return () => URL.revokeObjectURL(url)
  }, [src])

  useEffect(() => {
    if (!message) return
    const block = (e: Event) => e.preventDefault()
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && ['s', 'p', 'c'].includes(e.key.toLowerCase())) {
        e.preventDefault()
      }
    }
    document.addEventListener('contextmenu', block)
    document.addEventListener('dragstart', block)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('contextmenu', block)
      document.removeEventListener('dragstart', block)
      document.removeEventListener('keydown', onKey)
    }
  }, [message])

  if (!message) return null

  return (
    <div
      className="view-once-protected fixed inset-0 z-[70] flex flex-col bg-black/95 animate-fade-in"
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      <div className="flex items-center justify-between px-4 py-4 text-white">
        <div className="flex items-center gap-2 text-sm text-violet-300">
          <EyeOff className="h-4 w-4" />
          <span>View once · Right-click disabled</span>
        </div>
        <button
          onClick={onClose}
          className="rounded-full bg-white/10 p-2 text-white transition hover:bg-white/20"
          aria-label="Close"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="flex flex-1 items-center justify-center p-4">
        {src ? (
          <img
            src={src}
            alt="View once photo"
            draggable={false}
            onContextMenu={(e) => e.preventDefault()}
            className="max-h-full max-w-full rounded-xl object-contain shadow-2xl"
          />
        ) : error ? (
          <div className="text-center text-zinc-300">
            <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-violet-400" />
            <p>{error}</p>
          </div>
        ) : (
          <Loader2 className="h-8 w-8 animate-spin text-violet-400" />
        )}
      </div>

      <div className="px-4 pb-6 pt-2 text-center text-xs text-zinc-400 safe-bottom">
        This photo is deleted from the server as soon as it is opened.
      </div>
    </div>
  )
}
