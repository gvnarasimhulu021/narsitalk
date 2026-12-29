import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Megaphone, MessageCircleMore, Shield, Star, X } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { useAuth } from '../../context/AuthContext'
import { ChatList } from '../chat/ChatList'
import { ChatWindow } from '../chat/ChatWindow'

export function Workspace() {
  const { summaries, lockedChatIds, lockedFolderUnlocked, selectConversation } = useApp()
  const { isAdmin, announcements } = useAuth()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const [bannerDismissed, setBannerDismissed] = useState<string | null>(null)

  const activeId = params.get('c')
  const highlight = params.get('msg') || undefined
  const activeSummary = summaries.find((s) => s.conversation.id === activeId) || null
  const activeLocked = activeId ? lockedChatIds.has(activeId) : false

  useEffect(() => {
    if (activeId && activeLocked && !lockedFolderUnlocked) {
      selectConversation(null)
      setParams({}, { replace: true })
      return
    }
    if (activeId) selectConversation(activeId)
    else selectConversation(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, activeLocked, lockedFolderUnlocked])

  const openChat = (id: string) => setParams({ c: id })
  const backToList = () => setParams({})
  const banner = announcements[0]

  return (
    <div className="flex h-full flex-col bg-app">
      {banner && banner.is_active && bannerDismissed !== banner.id && (
        <div className="flex items-center gap-2.5 border-b border-violet-500/30 bg-violet-500/15 px-4 py-2 text-xs text-violet-200">
          <Megaphone className="h-4 w-4 shrink-0 text-violet-400" />
          <span className="flex-1">{banner.message}</span>
          <button
            onClick={() => setBannerDismissed(banner.id)}
            className="rounded-full p-0.5 hover:bg-white/10"
            aria-label="Dismiss announcement"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <div className={`${activeId ? 'hidden md:flex' : 'flex'} h-full w-full md:w-auto`}>
          <ChatList
            activeId={activeId}
            onSelect={openChat}
            onGoSettings={() => navigate('/settings')}
            onGoStarred={() => navigate('/starred')}
            onGoAdmin={() => navigate('/admin')}
          />
        </div>

        <div className={`${activeId ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 h-full`}>
          {activeSummary ? (
            <ChatWindow
              key={activeSummary.conversation.id}
              summary={activeSummary}
              onBack={backToList}
              onOpenStars={() => navigate('/starred')}
              initialHighlight={highlight}
            />
          ) : (
            <div className="flex h-full flex-1 flex-col items-center justify-center chat-wallpaper px-6 text-center">
              <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-3xl bg-gradient-purple shadow-2xl shadow-purple-900/40">
                <MessageCircleMore className="h-10 w-10 text-white" />
              </div>
              <h2 className="text-3xl font-bold text-gradient-purple">NarsiTalk</h2>
              <p className="mt-1.5 text-sm text-muted">Simple, fast, private messaging.</p>
              <div className="mt-8 flex flex-wrap justify-center gap-2">
                <button
                  onClick={() => navigate('/starred')}
                  className="flex items-center gap-2 rounded-xl border border-theme surface px-4 py-2.5 text-xs font-semibold text-main hover-theme"
                >
                  <Star className="h-4 w-4 text-amber-400" /> Starred messages
                </button>
                {isAdmin && (
                  <button
                    onClick={() => navigate('/admin')}
                    className="flex items-center gap-2 rounded-xl border border-violet-500/40 bg-violet-500/15 px-4 py-2.5 text-xs font-semibold text-violet-300"
                  >
                    <Shield className="h-4 w-4" /> Admin dashboard
                  </button>
                )}
              </div>
              <p className="mt-10 max-w-xs text-[11px] leading-relaxed text-muted">
                Select a chat to start messaging, or use + in the sidebar to open a conversation
                from a phone number or email.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
