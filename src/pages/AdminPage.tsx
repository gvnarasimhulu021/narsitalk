import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  Eye,
  Flag,
  HardDrive,
  Megaphone,
  MessageSquare,
  Search,
  Shield,
  ShieldOff,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { deleteMedia, getMediaUrl } from '../lib/storage'
import type { Announcement, Message, Profile, Report } from '../lib/types'
import { cn, displayName, formatBytes, formatListTime } from '../lib/utils'
import { useApp } from '../context/AppContext'
import { useAuth } from '../context/AuthContext'
import { Avatar } from '../components/common/Avatar'
import { Modal } from '../components/common/Modal'
import { AdminToneManager } from '../components/admin/AdminToneManager'

type AdminReport = Report & {
  reporter?: Profile | null
  reported?: Profile | null
  message?: Message | null
}

interface Stats {
  totalUsers: number
  onlineNow: number
  totalMessages: number
  openReports: number
  mediaBytes: number
}

export function AdminPage() {
  const { notify } = useApp()
  const { profile } = useAuth()
  const navigate = useNavigate()
  const [tab, setTab] = useState<'users' | 'tones' | 'reports' | 'announcements'>('users')
  const [stats, setStats] = useState<Stats>({
    totalUsers: 0,
    onlineNow: 0,
    totalMessages: 0,
    openReports: 0,
    mediaBytes: 0,
  })
  const [users, setUsers] = useState<Profile[]>([])
  const [reports, setReports] = useState<AdminReport[]>([])
  const [announcement, setAnnouncement] = useState<Announcement | null>(null)
  const [announcementText, setAnnouncementText] = useState('')
  const [userSearch, setUserSearch] = useState('')
  const [userFilter, setUserFilter] = useState<'all' | 'online' | 'banned' | 'admins'>('all')
  const [reportFilter, setReportFilter] = useState<'open' | 'resolved' | 'dismissed'>('open')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [banTarget, setBanTarget] = useState<{ userId: string; name: string } | null>(null)
  const [banReason, setBanReason] = useState('')
  const [reportModal, setReportModal] = useState<AdminReport | null>(null)
  const [detailsUser, setDetailsUser] = useState<Profile | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Profile | null>(null)
  const [deletingUser, setDeletingUser] = useState(false)

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [usersRes, msgCount, mediaRes, reportsRes, annRes] = await Promise.all([
        supabase.from('profiles').select('*').order('created_at', { ascending: false }).limit(1000),
        supabase.from('messages').select('id', { count: 'exact', head: true }),
        supabase.from('messages').select('file_size_bytes').not('media_url', 'is', null).limit(5000),
        supabase
          .from('reports')
          .select(
            '*, reporter:profiles!reports_reporter_id_fkey(id, display_name, email, avatar_url), reported:profiles!reports_reported_user_id_fkey(id, display_name, email, avatar_url), message:messages(*)',
          )
          .order('created_at', { ascending: false })
          .limit(300),
        supabase
          .from('announcements')
          .select('*')
          .eq('is_active', true)
          .order('created_at', { ascending: false })
          .limit(1),
      ])

      const allUsers = (usersRes.data || []) as Profile[]
      const allReports = (reportsRes.data || []) as unknown as AdminReport[]
      const activeAnnouncement = ((annRes.data || [])[0] as Announcement) || null
      setUsers(allUsers)
      setReports(allReports)
      setAnnouncement(activeAnnouncement)
      setAnnouncementText(activeAnnouncement?.message || '')
      setStats({
        totalUsers: allUsers.length,
        onlineNow: allUsers.filter((u) => u.is_online).length,
        totalMessages: msgCount.count || 0,
        openReports: allReports.filter((r) => r.status === 'open').length,
        mediaBytes: (mediaRes.data || []).reduce((sum, m) => sum + Number(m.file_size_bytes || 0), 0),
      })
    } catch (err) {
      console.error('Admin load', err)
      notify('Could not load admin data', 'error')
    } finally {
      setLoading(false)
    }
  }, [notify])

  useEffect(() => {
    void loadAll()
    const channel = supabase.channel('admin:live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => void loadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reports' }, () => void loadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements' }, () => void loadAll())
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [loadAll])

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase()
    return users.filter((u) => {
      if (userFilter === 'online' && !u.is_online) return false
      if (userFilter === 'banned' && !u.is_banned) return false
      if (userFilter === 'admins' && !u.is_admin) return false
      if (!q) return true
      return (
        (u.display_name || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.phone || '').toLowerCase().includes(q)
      )
    })
  }, [users, userSearch, userFilter])

  const filteredReports = reports.filter((r) => r.status === reportFilter)

  const toggleBan = async () => {
    if (!banTarget) return
    setBusy(true)
    const { error } = await supabase
      .from('profiles')
      .update({ is_banned: true, banned_reason: banReason.trim() || 'Violation of NarsiTalk guidelines' })
      .eq('id', banTarget.userId)
    setBusy(false)
    if (error) notify(error.message, 'error')
    else notify(`${banTarget.name} blocked`, 'success')
    setBanTarget(null)
    setBanReason('')
  }

  const unban = async (userId: string, name: string) => {
    const { error } = await supabase
      .from('profiles')
      .update({ is_banned: false, banned_reason: null })
      .eq('id', userId)
    if (error) notify(error.message, 'error')
    else notify(`${name} unblocked`, 'success')
  }

  const toggleAdmin = async (u: Profile) => {
    const { error } = await supabase
      .from('profiles')
      .update({ is_admin: !u.is_admin })
      .eq('id', u.id)
    if (error) notify(error.message, 'error')
    else notify(`${displayName(u)} ${u.is_admin ? 'removed from admins' : 'promoted to admin'}`, 'success')
  }

  const deleteUser = async () => {
    const target = deleteTarget
    if (!target || deletingUser) return
    setDeletingUser(true)
    const { error } = await supabase.rpc('admin_delete_user', { target_user_id: target.id })
    setDeletingUser(false)
    if (error) {
      notify(error.message, 'error')
      return
    }
    setUsers((prev) => prev.filter((u) => u.id !== target.id))
    setReports((prev) =>
      prev.filter(
        (r) =>
          r.reporter_id !== target.id &&
          r.reported_user_id !== target.id &&
          r.reporter?.id !== target.id &&
          r.reported?.id !== target.id,
      ),
    )
    setStats((prev) => ({
      ...prev,
      totalUsers: Math.max(0, prev.totalUsers - 1),
      onlineNow: Math.max(0, prev.onlineNow - (target.is_online ? 1 : 0)),
    }))
    setDetailsUser((prev) => (prev?.id === target.id ? null : prev))
    setDeleteTarget(null)
    notify(`${displayName(target)} deleted permanently`, 'success')
  }

  const setReportStatus = async (id: string, status: 'resolved' | 'dismissed') => {
    const { error } = await supabase.from('reports').update({ status }).eq('id', id)
    if (error) notify(error.message, 'error')
    else notify(`Report ${status}`, 'success')
    setReportModal(null)
  }

  const moderateMessage = async (report: AdminReport) => {
    if (!report.message) return
    setBusy(true)
    const { error } = await supabase
      .from('messages')
      .update({
        is_deleted: true,
        body: '',
        media_url: null,
        media_type: null,
        reply_to_id: null,
        file_size_bytes: 0,
        is_view_once: false,
      })
      .eq('id', report.message.id)
    if (report.message.media_url) {
      await deleteMedia([report.message.media_url]).catch(() => undefined)
    }
    setBusy(false)
    if (error) notify(error.message, 'error')
    else notify('Reported message deleted', 'success')
  }

  const publishAnnouncement = async () => {
    const text = announcementText.trim()
    if (!text) return
    setBusy(true)
    await supabase
      .from('announcements')
      .update({ is_active: false })
      .eq('is_active', true)
    const { error } = await supabase
      .from('announcements')
      .insert({ message: text, is_active: true, created_by: profile?.id || null })
    setBusy(false)
    if (error) notify(error.message, 'error')
    else notify('Global banner published', 'success')
    void loadAll()
  }

  const clearAnnouncement = async () => {
    setBusy(true)
    await supabase.from('announcements').update({ is_active: false }).eq('is_active', true)
    setBusy(false)
    setAnnouncementText('')
    notify('Global banner cleared', 'success')
    void loadAll()
  }

  return (
    <div className="flex h-full flex-col bg-app">
      <header className="surface flex items-center justify-between border-b px-3 py-3 sm:px-5">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/')}
            className="rounded-full p-2 text-muted hover-theme hover:text-main"
            aria-label="Back"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/20 text-violet-400">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-main">Admin Dashboard</h1>
            <p className="text-[11px] text-muted">NarsiTalk moderation & control</p>
          </div>
        </div>
        <button
          onClick={() => void loadAll()}
          className="rounded-lg border border-theme surface-2 px-3 py-1.5 text-xs font-medium text-muted hover-theme"
        >
          Refresh
        </button>
      </header>

      <div className="scrollbar-thin flex-1 overflow-y-auto p-3 sm:p-5">
        <div className="mx-auto max-w-5xl space-y-5">
          {/* Overview stats */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
            <StatCard icon={<Users className="h-4 w-4" />} label="Total Users" value={stats.totalUsers} />
            <StatCard icon={<span className="h-2 w-2 rounded-full bg-emerald-400" />} label="Online Now" value={stats.onlineNow} />
            <StatCard icon={<MessageSquare className="h-4 w-4" />} label="Messages" value={stats.totalMessages} />
            <StatCard icon={<Flag className="h-4 w-4" />} label="Open Reports" value={stats.openReports} highlight={stats.openReports > 0} />
            <StatCard icon={<HardDrive className="h-4 w-4" />} label="Media Used" value={`${formatBytes(stats.mediaBytes)}`} />
          </div>

          {/* Tabs */}
          <div className="flex gap-1 border-b border-theme">
            {(['users', 'tones', 'reports', 'announcements'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={cn(
                  'relative px-4 py-3 text-xs font-semibold capitalize transition',
                  tab === t ? 'text-violet-400' : 'text-muted hover:text-main',
                )}
              >
                {t === 'tones' ? 'Tones' : t}
                {t === 'reports' && stats.openReports > 0 && (
                  <span className="ml-1.5 rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] text-white">
                    {stats.openReports}
                  </span>
                )}
                {tab === t && (
                  <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-gradient-purple" />
                )}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="flex justify-center py-16">
              <div className="h-7 w-7 animate-spin rounded-full border-2 border-violet-500 border-t-transparent" />
            </div>
          ) : tab === 'users' ? (
            <div className="space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="flex flex-1 items-center gap-2 rounded-xl border border-theme surface-2 px-3 py-2">
                  <Search className="h-4 w-4 text-muted" />
                  <input
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search name, email, or phone…"
                    className="flex-1 bg-transparent text-sm text-main outline-none placeholder:text-muted"
                  />
                </div>
                <div className="flex flex-wrap gap-1">
                  {(['all', 'online', 'banned', 'admins'] as const).map((f) => (
                    <button
                      key={f}
                      onClick={() => setUserFilter(f)}
                      className={cn(
                        'rounded-lg border px-3 py-2 text-xs font-medium capitalize transition',
                        userFilter === f
                          ? 'border-violet-500 bg-violet-500/20 text-violet-300'
                          : 'border-theme surface-2 text-muted hover-theme',
                      )}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                {filteredUsers.map((u) => (
                  <div
                    key={u.id}
                    className="surface flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2.5 sm:flex-nowrap"
                  >
                    <Avatar size="sm" profile={u} showOnline />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-main">{displayName(u)}</span>
                        <span
                          className={cn(
                            'rounded px-1.5 py-0.5 text-[10px] font-semibold',
                            u.is_online
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-zinc-500/15 text-muted',
                          )}
                        >
                          {u.is_online ? 'Online' : 'Offline'}
                        </span>
                        {u.is_admin && <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-bold text-violet-300">ADMIN</span>}
                        {u.is_banned && <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-400">BLOCKED</span>}
                      </div>
                      <p className="truncate text-[11px] text-muted">
                        {u.display_name || 'Unnamed'} · {u.email || 'No email'}
                        {u.phone ? ` · ${u.phone}` : ''} · joined {formatListTime(u.created_at)}
                      </p>
                      {u.is_banned && u.banned_reason && (
                        <p className="mt-0.5 text-[11px] text-rose-400">Reason: {u.banned_reason}</p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <button
                        onClick={() => setDetailsUser(u)}
                        title="View user details"
                        className="flex items-center gap-1 rounded-lg border border-theme surface-2 px-2.5 py-1.5 text-[11px] font-semibold text-muted transition hover-theme"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">View Details</span>
                      </button>
                      <button
                        onClick={() => void toggleAdmin(u)}
                        title={u.is_admin ? 'Remove admin' : 'Make admin'}
                        className={cn(
                          'flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition',
                          u.is_admin
                            ? 'border-violet-500/40 bg-violet-500/15 text-violet-300'
                            : 'border-theme surface-2 text-muted hover-theme',
                        )}
                      >
                        {u.is_admin ? <ShieldOff className="h-3.5 w-3.5" /> : <Shield className="h-3.5 w-3.5" />}
                        <span className="hidden sm:inline">{u.is_admin ? 'Remove admin' : 'Make admin'}</span>
                      </button>
                      {u.is_banned ? (
                        <button
                          onClick={() => void unban(u.id, displayName(u))}
                          className="flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-400"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Unblock
                        </button>
                      ) : (
                        <button
                          onClick={() => setBanTarget({ userId: u.id, name: displayName(u) })}
                          title="Block user"
                          className="flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-400"
                        >
                          <Ban className="h-3.5 w-3.5" /> Block
                        </button>
                      )}
                      {!u.is_admin && (
                        <button
                          onClick={() => setDeleteTarget(u)}
                          title="Delete user permanently"
                          className="flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-600/15 px-2.5 py-1.5 text-[11px] font-semibold text-rose-400 transition hover:bg-rose-600/25"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Delete User</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                {filteredUsers.length === 0 && (
                  <p className="py-10 text-center text-sm text-muted">No users match this filter.</p>
                )}
              </div>
            </div>
          ) : tab === 'reports' ? (
            <div className="space-y-3">
              <div className="flex gap-1">
                {(['open', 'resolved', 'dismissed'] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setReportFilter(f)}
                    className={cn(
                      'rounded-lg border px-3 py-2 text-xs font-medium capitalize transition',
                      reportFilter === f
                        ? 'border-violet-500 bg-violet-500/20 text-violet-300'
                        : 'border-theme surface-2 text-muted hover-theme',
                    )}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <div className="space-y-2.5">
                {filteredReports.map((r) => (
                  <div key={r.id} className="surface rounded-xl border p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-main">Report · {r.reason}</p>
                        <p className="mt-0.5 text-[11px] text-muted">{formatListTime(r.created_at)} · {r.status}</p>
                      </div>
                      <button
                        onClick={() => setReportModal(r)}
                        className="rounded-lg bg-gradient-purple px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Review
                      </button>
                    </div>
                    <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
                      <div className="surface-2 rounded-lg border border-theme px-3 py-2">
                        <span className="text-muted">Reporter: </span>
                        <span className="font-medium text-main">{displayName(r.reporter)}</span>
                      </div>
                      <div className="surface-2 rounded-lg border border-theme px-3 py-2">
                        <span className="text-muted">Reported: </span>
                        <span className="font-medium text-rose-400">{displayName(r.reported)}</span>
                      </div>
                    </div>
                    {r.message && (
                      <p className="mt-2 truncate rounded-lg border border-theme surface-2 px-3 py-2 text-xs text-muted">
                        Message: {r.message.is_deleted ? 'deleted' : r.message.body || `📎 ${r.message.media_type}`}
                      </p>
                    )}
                  </div>
                ))}
                {filteredReports.length === 0 && (
                  <p className="py-10 text-center text-sm text-muted">No {reportFilter} reports.</p>
                )}
              </div>
            </div>
          ) : tab === 'announcements' ? (
            <div className="surface max-w-2xl rounded-2xl border p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-main">
                <Megaphone className="h-4 w-4 text-violet-400" /> Global System Banner
              </h2>
              <p className="mt-1 text-xs text-muted">
                Published announcements appear at the top of every user&apos;s workspace.
              </p>
              {announcement && (
                <div className="mt-4 rounded-xl border border-violet-500/30 bg-violet-500/10 px-3 py-2.5 text-sm text-violet-200">
                  <span className="font-semibold">Live: </span>{announcement.message}
                </div>
              )}
              <textarea
                rows={3}
                value={announcementText}
                onChange={(e) => setAnnouncementText(e.target.value)}
                placeholder="Type an announcement (e.g. Scheduled maintenance tonight at 11 PM)…"
                className="surface-2 mt-4 w-full resize-none rounded-xl border border-theme px-3 py-2.5 text-sm text-main outline-none focus:border-violet-500"
              />
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  onClick={() => void publishAnnouncement()}
                  disabled={busy || !announcementText.trim()}
                  className="rounded-xl bg-gradient-purple px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {busy ? 'Publishing…' : 'Publish banner'}
                </button>
                {announcement && (
                  <button
                    onClick={() => void clearAnnouncement()}
                    disabled={busy}
                    className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs font-semibold text-rose-400"
                  >
                    Clear live banner
                  </button>
                )}
              </div>
            </div>
          ) : (
            <AdminToneManager />
          )}
        </div>
      </div>

      {/* User details modal */}
      <Modal
        open={Boolean(detailsUser)}
        onClose={() => setDetailsUser(null)}
        title="User Details"
      >
        {detailsUser && (
          <div className="space-y-4 p-5">
            <div className="flex items-center gap-3">
              <Avatar size="lg" profile={detailsUser} showOnline />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="truncate text-base font-semibold text-main">
                    {displayName(detailsUser)}
                  </p>
                  {detailsUser.is_admin && (
                    <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-bold text-violet-300">
                      ADMIN
                    </span>
                  )}
                  {detailsUser.is_banned && (
                    <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-400">
                      BLOCKED
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-muted">
                  {detailsUser.is_online ? 'Online' : 'Offline'}
                </p>
              </div>
            </div>

            <div className="grid gap-2 text-xs sm:grid-cols-2">
              <DetailRow label="Email" value={detailsUser.email || '—'} />
              <DetailRow label="Phone" value={detailsUser.phone || '—'} />
              <DetailRow
                label="About / Bio"
                value={detailsUser.about || '—'}
                className="sm:col-span-2"
              />
              <DetailRow label="User ID" value={detailsUser.id} mono className="sm:col-span-2" />
              <DetailRow
                label="Account created"
                value={new Date(detailsUser.created_at).toLocaleString()}
                className="sm:col-span-2"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setDetailsUser(null)}
                className="flex-1 rounded-xl border border-theme surface-2 py-2.5 text-xs font-semibold text-muted hover-theme"
              >
                Close
              </button>
              {!detailsUser.is_admin && (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteTarget(detailsUser)
                    setDetailsUser(null)
                  }}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 py-2.5 text-xs font-semibold text-white transition hover:bg-rose-700"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete User
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Delete user confirmation modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deletingUser) setDeleteTarget(null)
        }}
        dismissible={!deletingUser}
        title="Delete user"
      >
        <div className="space-y-4 p-5">
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3">
            <Trash2 className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <div className="text-xs">
              <p className="font-semibold text-rose-400">Permanent deletion</p>
              <p className="mt-1 leading-relaxed text-rose-300/80">
                Their profile, chats, messages, and media will be removed. This action cannot be
                undone.
              </p>
            </div>
          </div>
          <p className="text-sm text-main">
            Are you sure you want to permanently delete{' '}
            <span className="font-semibold">
              {deleteTarget ? displayName(deleteTarget) : ''}
            </span>
            ?
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              disabled={deletingUser}
              className="flex-1 rounded-xl border border-theme surface py-2.5 text-sm text-muted disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void deleteUser()}
              disabled={deletingUser}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {deletingUser ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              {deletingUser ? 'Deleting…' : 'Delete User'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Ban modal */}
      <Modal open={Boolean(banTarget)} onClose={() => setBanTarget(null)} title="Block user">
        <div className="space-y-4 p-5">
          <p className="text-sm text-main">
            Block <span className="font-semibold">{banTarget?.name}</span>? They will be locked out
            of chats and unable to send messages.
          </p>
          <div>
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-muted">
              Reason (shown to user)
            </label>
            <textarea
              rows={3}
              value={banReason}
              onChange={(e) => setBanReason(e.target.value)}
              placeholder="Violation of NarsiTalk guidelines…"
              className="surface-2 w-full resize-none rounded-xl border border-theme px-3 py-2.5 text-sm text-main outline-none focus:border-violet-500"
            />
          </div>
          <div className="flex gap-2">
            <button onClick={() => setBanTarget(null)} className="flex-1 rounded-xl border border-theme surface py-2.5 text-sm text-muted">
              Cancel
            </button>
            <button
              onClick={() => void toggleBan()}
              disabled={busy}
              className="flex-1 rounded-xl bg-rose-600 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {busy ? 'Blocking…' : 'Block user'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Report review modal */}
      <Modal open={Boolean(reportModal)} onClose={() => setReportModal(null)} title="Review report">
        {reportModal && (
          <div className="space-y-4 p-5">
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm">
              <p className="font-semibold text-rose-400">{reportModal.reason}</p>
              <p className="mt-2 text-xs text-main">
                <span className="text-muted">Reporter:</span> {displayName(reportModal.reporter)}
              </p>
              <p className="text-xs text-main">
                <span className="text-muted">Reported:</span> {displayName(reportModal.reported)}
              </p>
              {reportModal.reported?.email && (
                <p className="text-xs text-muted">{reportModal.reported.email}</p>
              )}
            </div>

            {reportModal.message && (
              <div className="surface-2 rounded-xl border border-theme p-3 text-sm">
                <p className="mb-1 text-[10px] uppercase tracking-wider text-muted">Flagged message</p>
                {reportModal.message.media_type === 'image' && reportModal.message.media_url && !reportModal.message.is_view_once && (
                  <img
                    src={getMediaUrl(reportModal.message.media_url) || ''}
                    alt="Flagged"
                    className="mb-2 max-h-40 rounded-lg object-cover"
                  />
                )}
                <p className="whitespace-pre-wrap text-main">
                  {reportModal.message.is_deleted
                    ? 'Deleted'
                    : reportModal.message.body || `📎 ${reportModal.message.media_type}`}
                </p>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              {reportModal.message && !reportModal.message.is_deleted && (
                <button
                  onClick={() => void moderateMessage(reportModal)}
                  disabled={busy}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete Message
                </button>
              )}
              {reportModal.reported && !reportModal.reported.is_banned && (
                <button
                  onClick={() => {
                    setBanTarget({
                      userId: reportModal.reported!.id,
                      name: displayName(reportModal.reported),
                    })
                    setReportModal(null)
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 py-2.5 text-xs font-semibold text-rose-400"
                >
                  <Ban className="h-3.5 w-3.5" /> Ban User
                </button>
              )}
              <button
                onClick={() => void setReportStatus(reportModal.id, 'resolved')}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 py-2.5 text-xs font-semibold text-emerald-400"
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Resolve
              </button>
              <button
                onClick={() => void setReportStatus(reportModal.id, 'dismissed')}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-theme surface-2 py-2.5 text-xs font-semibold text-muted"
              >
                <XCircle className="h-3.5 w-3.5" /> Dismiss
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

function DetailRow({
  label,
  value,
  mono = false,
  className,
}: {
  label: string
  value: string
  mono?: boolean
  className?: string
}) {
  return (
    <div className={cn('surface-2 rounded-lg border border-theme px-3 py-2', className)}>
      <p className="text-[10px] font-medium uppercase tracking-wider text-muted">{label}</p>
      <p
        className={cn(
          'mt-0.5 break-words text-main',
          mono && 'break-all font-mono text-[11px]',
        )}
      >
        {value}
      </p>
    </div>
  )
}

function StatCard({
  icon,
  label,
  value,
  highlight = false,
}: {
  icon: React.ReactNode
  label: string
  value: number | string
  highlight?: boolean
}) {
  return (
    <div className="surface rounded-2xl border p-4">
      <div className="flex items-center justify-between text-muted">
        <span className="text-[11px] font-medium uppercase tracking-wider">{label}</span>
        <span className={highlight ? 'text-rose-400' : 'text-violet-400'}>{icon}</span>
      </div>
      <p className={cn('mt-2 text-2xl font-bold', highlight ? 'text-rose-400' : 'text-main')}>
        {value}
      </p>
    </div>
  )
}
