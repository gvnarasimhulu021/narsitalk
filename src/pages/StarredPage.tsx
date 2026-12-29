import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Star, Trash2 } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { displayName, formatListTime, isPersonalNote } from '../lib/utils'
import { renderFormattedText } from '../lib/formatText'
import { getMediaUrl } from '../lib/storage'

export function StarredPage() {
  const { starred, summaries, profilesById, toggleStar } = useApp()
  const navigate = useNavigate()

  return (
    <div className="flex h-full flex-col bg-app">
      <header className="surface flex items-center gap-3 border-b px-3 py-3 sm:px-5">
        <button
          onClick={() => navigate('/')}
          className="rounded-full p-2 text-muted hover-theme hover:text-main"
          aria-label="Back"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <Star className="h-5 w-5 fill-amber-400 text-amber-400" />
        <div>
          <h1 className="text-base font-semibold text-main">Starred messages</h1>
          <p className="text-[11px] text-muted">{starred.length} saved message{starred.length === 1 ? '' : 's'}</p>
        </div>
      </header>

      <div className="scrollbar-thin flex-1 overflow-y-auto p-3 sm:p-5">
        {starred.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-400/10 text-amber-400">
              <Star className="h-7 w-7" />
            </div>
            <p className="text-sm font-semibold text-main">Nothing starred yet</p>
            <p className="mt-1 max-w-xs text-xs text-muted">
              Long-press or right-click any message and tap the star icon to save it here.
            </p>
          </div>
        ) : (
          <div className="mx-auto max-w-2xl space-y-2.5">
            {starred.map((item) => {
              const m = item.messages
              if (!m) return null
              const conv = summaries.find((s) => s.conversation.id === m.conversation_id)
              const sender = profilesById[m.sender_id]
              const imageUrl = m.media_type === 'image' && !m.is_view_once ? getMediaUrl(m.media_url) : null
              return (
                <div
                  key={item.message_id}
                  className="surface flex items-start gap-3 rounded-2xl border p-3.5 transition hover-theme"
                >
                  <button
                    onClick={() => navigate(`/?c=${m.conversation_id}&msg=${m.id}`)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-violet-400">
                        {conv ? (isPersonalNote(conv) ? 'Personal Note' : displayName(conv.other)) : 'Chat'}
                      </span>
                      <span className="text-muted">{formatListTime(m.created_at)}</span>
                    </div>
                    <p className="mt-1 text-[11px] text-muted">
                      {m.sender_id === conv?.member.user_id ? 'You' : displayName(sender)}
                    </p>
                    {imageUrl && (
                      <img src={imageUrl} alt="Starred" className="mt-2 max-h-36 rounded-lg object-cover" />
                    )}
                    <p className="mt-1.5 whitespace-pre-wrap break-words text-sm text-main">
                      {m.is_deleted
                        ? 'This message was deleted'
                        : m.media_type === 'video'
                          ? '🎬 Video'
                          : m.media_type === 'document'
                            ? `📄 ${m.body || 'Document'}`
                            : m.media_type === 'audio'
                              ? '🎤 Voice note'
                              : m.media_type === 'location'
                                ? '📍 Location'
                                : renderFormattedText(m.body)}
                    </p>
                  </button>
                  <button
                    onClick={() => void toggleStar(m.id)}
                    className="rounded-full p-2 text-muted hover:text-rose-400"
                    title="Remove star"
                    aria-label="Remove star"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
