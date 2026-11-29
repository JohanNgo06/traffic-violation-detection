import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, Clapperboard, LoaderCircle, Trash2 } from 'lucide-react'
import { deleteSession, getSessions, isMockMode } from '../services/dashboardService.js'

function SessionsPage() {
  const navigate = useNavigate()
  const [sessions, setSessions] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [deletingId, setDeletingId] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError('')
      try {
        const data = await getSessions()
        if (active) setSessions(data)
      } catch (requestError) {
        if (active) setError(requestError.message || 'Không thể tải danh sách video.')
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => { active = false }
  }, [])

  async function handleDelete(session) {
    const confirmed = window.confirm(`Bạn có chắc muốn xóa phiên "${session.title || session.name || session._id}"?`)
    if (!confirmed) return
    setDeletingId(session._id)
    setError('')
    try {
      await deleteSession(session._id)
      setSessions((current) => current.filter((item) => item._id !== session._id))
    } catch (requestError) {
      setError(requestError.message || 'Không thể xóa phiên video.')
    } finally {
      setDeletingId('')
    }
  }

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-white/[0.07] bg-gradient-to-br from-[#101d31] to-[#0b1422] p-5 sm:p-7">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-300">Thư viện video</p>
        <div className="mt-2 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <h2 className="text-2xl font-semibold text-white">Video của tôi</h2>
            <p className="mt-2 text-sm text-slate-400">Quản lý các phiên tải video và cấu hình.</p>
          </div>
          {isMockMode && <span className="w-fit rounded-full border border-amber-300/20 bg-amber-300/[0.08] px-3 py-1.5 text-xs text-amber-200">Dữ liệu mô phỏng</span>}
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-400/20 bg-rose-400/[0.07] px-4 py-3 text-sm text-rose-200" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3].map((item) => <div className="h-72 animate-pulse rounded-2xl border border-white/[0.06] bg-white/[0.025]" key={item} />)}
        </div>
      ) : sessions.length === 0 ? (
        <div className="flex h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-700/70 text-center">
          <Clapperboard className="text-slate-600" size={28} />
          <p className="mt-3 text-sm font-medium text-slate-300">Chưa có video</p>
          <p className="mt-1 text-xs text-slate-500">Tải video mới để bắt đầu phiên giám sát.</p>
        </div>
      ) : (
        <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {sessions.map((session) => {
            const id = session._id
            const title = session.title || session.name || 'Phiên chưa đặt tên'
            const status = session.status || session.processingStatus || 'Chưa xác định'
            const thumbnail = getThumbnailUrl(session.firstFrameUrl)
            return (
              <article className="overflow-hidden rounded-2xl border border-white/[0.07] bg-[#0c1523]" key={id}>
                <div className="h-44 overflow-hidden bg-black">
                  <img
                    alt={`Thumbnail ${title}`}
                    className="h-full w-full object-cover"
                    onError={(event) => { event.currentTarget.src = '/mock/evidence-placeholder.svg' }}
                    src={thumbnail}
                  />
                </div>
                <div className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="truncate text-sm font-semibold text-slate-200" title={title}>{title}</h3>
                    <StatusBadge status={status} />
                  </div>
                  <p className="mt-3 text-[11px] text-slate-500">ID: <span className="break-all text-slate-400">{id}</span></p>
                  {session.createdAt && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      Tạo lúc: {formatDate(session.createdAt)}
                    </p>
                  )}
                  <div className="mt-4 flex gap-2">
                    <button
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-blue-400/20 bg-blue-400/[0.07] px-3 py-2.5 text-xs font-medium text-blue-200 transition hover:bg-blue-400/[0.12]"
                      onClick={() => navigate(`/violations?sessionId=${encodeURIComponent(id)}`)}
                      type="button"
                    >
                      <AlertTriangle size={14} />
                      Xem vi phạm
                    </button>
                    <button
                      aria-label={`Xóa ${title}`}
                      className="inline-flex min-w-11 items-center justify-center rounded-xl border border-rose-400/20 px-3 text-rose-200 transition hover:bg-rose-400/[0.08] disabled:opacity-60"
                      disabled={deletingId === id}
                      onClick={() => handleDelete(session)}
                      type="button"
                    >
                      {deletingId === id ? <LoaderCircle className="animate-spin" size={16} /> : <Trash2 size={16} />}
                    </button>
                  </div>
                </div>
              </article>
            )
          })}
        </section>
      )}
    </div>
  )
}

function getThumbnailUrl(path) {
  if (!path) return '/mock/evidence-placeholder.svg'
  if (path.startsWith('http') || path.startsWith('/mock/')) return path
  return `http://localhost:5000${path.startsWith('/') ? '' : '/'}${path}`
}

function formatDate(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Không rõ'
    : date.toLocaleString('vi-VN')
}

function StatusBadge({ status }) {
  const normalized = String(status).toLowerCase()
  const style = normalized === 'analyzing'
    ? 'border-emerald-400/20 bg-emerald-400/[0.08] text-emerald-200'
    : normalized === 'stopped'
      ? 'border-slate-400/20 bg-slate-400/[0.08] text-slate-300'
      : normalized === 'completed'
        ? 'border-blue-400/20 bg-blue-400/[0.08] text-blue-200'
        : 'border-slate-400/20 bg-slate-400/[0.08] text-slate-400'

  return (
    <span className={`shrink-0 rounded-full border px-2 py-1 text-[10px] ${style}`}>
      {normalized === 'analyzing' ? 'Đang xử lý' : normalized === 'stopped' ? 'Đã dừng' : normalized === 'completed' ? 'Hoàn tất' : 'Chưa xác định'}
    </span>
  )
}

export default SessionsPage
