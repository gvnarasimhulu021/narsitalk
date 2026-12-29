import { useState } from 'react'
import { Flag } from 'lucide-react'
import { Modal } from './Modal'
import { REPORT_REASONS } from '../../lib/utils'
import { useApp } from '../../context/AppContext'

interface ReportModalProps {
  open: boolean
  onClose: () => void
  reportedUserId: string
  reportedName: string
  messageId?: string | null
}

export function ReportModal({
  open,
  onClose,
  reportedUserId,
  reportedName,
  messageId,
}: ReportModalProps) {
  const { reportContent } = useApp()
  const [reason, setReason] = useState(REPORT_REASONS[0])
  const [details, setDetails] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    setBusy(true)
    await reportContent(
      reportedUserId,
      details.trim() ? `${reason}: ${details.trim()}` : reason,
      messageId || null,
    )
    setBusy(false)
    setDetails('')
    onClose()
  }

  return (
    <Modal open={open} onClose={onClose} title="Report to admins">
      <div className="space-y-4 p-5">
        <div className="flex items-start gap-3 rounded-xl border border-rose-500/25 bg-rose-500/10 p-3 text-sm">
          <Flag className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <p className="text-main">
            Reporting <span className="font-semibold">{reportedName}</span>
            {messageId ? ' and the flagged message' : ''}. Admins will review your report.
          </p>
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-muted">
            Reason
          </label>
          <select
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="surface-2 w-full rounded-xl border border-theme px-3 py-2.5 text-sm text-main outline-none focus:border-violet-500"
          >
            {REPORT_REASONS.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-muted">
            Details (optional)
          </label>
          <textarea
            rows={3}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Anything else admins should know…"
            className="surface-2 w-full resize-none rounded-xl border border-theme px-3 py-2.5 text-sm text-main outline-none focus:border-violet-500"
          />
        </div>
        <div className="flex gap-2">
          <button
            onClick={onClose}
            className="flex-1 rounded-xl border border-theme surface py-2.5 text-sm font-medium text-muted hover-theme"
          >
            Cancel
          </button>
          <button
            onClick={() => void submit()}
            disabled={busy}
            className="flex-1 rounded-xl bg-gradient-purple py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy ? 'Submitting…' : 'Submit report'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
