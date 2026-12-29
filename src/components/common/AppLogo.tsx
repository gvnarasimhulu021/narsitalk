import { MessageCircleMore } from 'lucide-react'
import { cn } from '../../lib/utils'

export function AppLogo({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  return (
    <div className="flex items-center gap-2.5">
      <div
        className={cn(
          'flex items-center justify-center rounded-2xl bg-gradient-purple shadow-lg shadow-purple-900/40',
          size === 'sm' ? 'h-9 w-9' : size === 'lg' ? 'h-14 w-14' : 'h-11 w-11',
        )}
      >
        <MessageCircleMore
          className={cn(
            'text-white',
            size === 'sm' ? 'h-5 w-5' : size === 'lg' ? 'h-8 w-8' : 'h-6 w-6',
          )}
        />
      </div>
      <div className="leading-tight">
        <div
          className={cn(
            'font-bold tracking-tight text-gradient-purple',
            size === 'sm' ? 'text-lg' : size === 'lg' ? 'text-3xl' : 'text-xl',
          )}
        >
          NarsiTalk
        </div>
        {size !== 'sm' && (
          <p className="text-[10px] tracking-wide text-zinc-400">
            Simple, fast, private messaging.
          </p>
        )}
      </div>
    </div>
  )
}
