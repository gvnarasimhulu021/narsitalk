import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { cn } from '../../lib/utils'

export function Toasts() {
  const { toasts, dismissToast } = useApp()
  if (!toasts.length) return null
  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-[80] flex w-[min(92vw,380px)] -translate-x-1/2 flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={cn(
            'pointer-events-auto flex items-center gap-3 rounded-xl border px-4 py-3 text-sm shadow-xl animate-fade-in backdrop-blur-md',
            toast.kind === 'error'
              ? 'border-rose-500/40 bg-rose-950/90 text-rose-100'
              : toast.kind === 'success'
                ? 'border-purple-500/40 bg-[#1c1530]/95 text-purple-100'
                : 'border-[#272038] bg-[#1a1526]/95 text-zinc-100',
          )}
        >
          {toast.kind === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          ) : toast.kind === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-violet-400" />
          ) : (
            <Info className="h-4 w-4 shrink-0 text-violet-300" />
          )}
          <span className="flex-1">{toast.message}</span>
          <button onClick={() => dismissToast(toast.id)} className="text-zinc-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  )
}
