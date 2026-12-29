import { getMediaUrl } from '../../lib/storage'
import { cn, initials } from '../../lib/utils'
interface AvatarProfile {
  id?: string
  avatar_url?: string | null
  display_name?: string | null
  email?: string | null
  is_online?: boolean
}

interface AvatarProps {
  profile?: AvatarProfile | null
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  showOnline?: boolean
  className?: string
}

const SIZES = {
  xs: 'h-8 w-8 text-[11px]',
  sm: 'h-10 w-10 text-xs',
  md: 'h-12 w-12 text-sm',
  lg: 'h-16 w-16 text-lg',
  xl: 'h-28 w-28 text-3xl',
}

export function Avatar({ profile, size = 'md', showOnline = false, className }: AvatarProps) {
  const url = getMediaUrl(profile?.avatar_url)
  return (
    <div className={cn('relative shrink-0', className)}>
      <div
        className={cn(
          'flex items-center justify-center rounded-full font-semibold uppercase tracking-wide',
          'bg-gradient-purple text-white ring-2 ring-[var(--border)]',
          SIZES[size],
        )}
      >
        {url ? (
          <img
            src={url}
            alt={profile?.display_name || 'Avatar'}
            className="h-full w-full rounded-full object-cover"
          />
        ) : (
          initials(profile?.display_name, profile?.email)
        )}
      </div>
      {showOnline && (
        <span
          className={cn(
            'absolute bottom-0 right-0 rounded-full border-2 border-[var(--surface)]',
            size === 'xl' ? 'h-6 w-6' : 'h-3 w-3',
            profile?.is_online ? 'bg-emerald-400' : 'bg-zinc-500',
          )}
          title={profile?.is_online ? 'Online' : 'Offline'}
        />
      )}
    </div>
  )
}
