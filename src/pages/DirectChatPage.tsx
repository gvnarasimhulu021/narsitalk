import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Loader2, UserX } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { AppLogo } from '../components/common/AppLogo'

export function DirectChatPage() {
  const { identifier } = useParams<{ identifier: string }>()
  const { startOrOpenDirectChat } = useApp()
  const navigate = useNavigate()
  const attempted = useRef(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!identifier || attempted.current) return
    attempted.current = true
    void (async () => {
      const id = await startOrOpenDirectChat(identifier)
      if (id) navigate(`/?c=${id}`, { replace: true })
      else setError(`No NarsiTalk user matches "${decodeURIComponent(identifier)}"`)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identifier])

  return (
    <div className="flex min-h-full flex-col items-center justify-center bg-app px-5">
      <AppLogo />
      {error ? (
        <div className="surface mt-8 w-full max-w-md rounded-2xl border p-7 text-center shadow-panel">
          <UserX className="mx-auto mb-3 h-10 w-10 text-rose-400" />
          <h1 className="text-lg font-bold text-main">Chat not found</h1>
          <p className="mt-2 text-sm text-muted">{error}</p>
          <p className="mt-1 text-xs text-muted">
            Ask them to add their phone number from their profile, or check the email/phone in the link.
          </p>
          <button
            onClick={() => navigate('/', { replace: true })}
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-gradient-purple px-5 py-2.5 text-sm font-semibold text-white"
          >
            <ArrowLeft className="h-4 w-4" /> Back to NarsiTalk
          </button>
        </div>
      ) : (
        <div className="mt-8 flex flex-col items-center gap-3 text-muted">
          <Loader2 className="h-7 w-7 animate-spin text-violet-400" />
          <p className="text-sm">Opening chat…</p>
        </div>
      )}
    </div>
  )
}
