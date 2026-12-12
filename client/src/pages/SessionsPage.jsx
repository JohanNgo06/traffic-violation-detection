import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, Clapperboard, LoaderCircle, Trash2, X } from 'lucide-react'
import { deleteSession, getSessions, isMockMode } from '../services/dashboardService.js'
import { getSessionStatusLabel, normalizeSessionStatus } from '../utils/sessionStatus.js'

function SessionsPage() {
  const navigate = useNavigate()
  const [sessions, setSessions] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [errorType, setErrorType] = useState('')
  const [deletingId, setDeletingId] = useState('')
  const [pendingDelete, setPendingDelete] = useState(null)

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError('')
      setErrorType('')
      try {
        const data = await getSessions()
        if (active) setSessions(data)
      } catch (requestError) {
        if (active) {
          setErrorType('load')
          setError(requestError.message || 'Không thể tải danh sách video.')
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => { active = false }
  }, [])

  async function handleDelete(session) {
    setDeletingId(session._id)
    setError('')
    setErrorType('')
    try {
      await deleteSession(session._id)
      setSessions((current) => current.filter((item) => item._id !== session._id))
      setPendingDelete(null)
    } catch (requestError) {
      setErrorType('delete')
      setError(requestError.message || 'Không thể xóa phiên video.')
    } finally {
      setDeletingId('')
    }
  }

  return (
    <div className="tv-management-page tv-sessions-page">
      <header className="tv-management-heading">
        <div>
          <p className="tv-management-kicker">Thư viện giám sát</p>
          <h2 className="tv-management-title">Video của tôi</h2>
          <p className="tv-management-description">Quản lý các phiên video và mở nhanh lịch sử vi phạm.</p>
        </div>
        {isMockMode && <span className="tv-mode-badge">Dữ liệu mô phỏng</span>}
      </header>

      {error && (
        <div className="tv-state-error-panel" role="alert">
          <span className="tv-state-error-panel__mark" aria-hidden="true">!</span>
          <div>
            <h3>{errorType === 'delete' ? 'Không thể xóa video' : 'Không thể tải thư viện video'}</h3>
            <p>{error}</p>
          </div>
        </div>
      )}

      {loading ? (
        <SessionsLoading />
      ) : error && sessions.length === 0 ? null : sessions.length === 0 ? (
        <EmptySessions />
      ) : (
        <section aria-label="Danh sách video" className="tv-session-grid">
          {sessions.map((session) => {
            const id = session._id
            const title = session.title || session.name || 'Phiên chưa đặt tên'
            const status = normalizeSessionStatus(session.status || session.processingStatus)
            const thumbnail = getThumbnailUrl(session.firstFrameUrl)
            return (
              <article className="tv-session-card" key={id}>
                <div className="tv-session-card__thumbnail">
                  <img
                    alt={`Ảnh xem trước video ${title}`}
                    onError={(event) => { event.currentTarget.src = '/mock/session-preview-placeholder.svg' }}
                    src={thumbnail}
                  />
                </div>
                <div className="tv-session-card__body">
                  <div className="tv-session-card__heading">
                    <h3 title={title}>{title}</h3>
                    <StatusBadge status={status} />
                  </div>
                  <dl className="tv-session-card__metadata">
                    <div>
                      <dt>Mã phiên</dt>
                      <dd className="tv-session-card__id" title={id}>{id}</dd>
                    </div>
                    {session.createdAt && (
                      <div>
                        <dt>Ngày tạo</dt>
                        <dd className="tv-session-card__date">{formatDate(session.createdAt)}</dd>
                      </div>
                    )}
                  </dl>
                  <div className="tv-session-card__actions">
                    <button
                      className="tv-session-card__violations"
                      onClick={() => navigate(`/violations?sessionId=${encodeURIComponent(id)}`)}
                      type="button"
                    >
                      <AlertTriangle aria-hidden="true" size={15} />
                      Xem vi phạm
                    </button>
                    <button
                      aria-label={`Xóa ${title}`}
                      className="tv-session-card__delete"
                      disabled={deletingId === id}
                      onClick={() => setPendingDelete(session)}
                      type="button"
                    >
                      {deletingId === id ? <LoaderCircle aria-hidden="true" className="tv-spin" size={17} /> : <Trash2 aria-hidden="true" size={17} />}
                    </button>
                  </div>
                </div>
              </article>
            )
          })}
        </section>
      )}

      {pendingDelete && (
        <DeleteSessionDialog
          session={pendingDelete}
          busy={deletingId === pendingDelete._id}
          onCancel={() => {
            if (!deletingId) setPendingDelete(null)
          }}
          onConfirm={() => handleDelete(pendingDelete)}
        />
      )}
    </div>
  )
}

function getThumbnailUrl(path) {
  if (!path || path === '/mock/evidence-placeholder.svg') return '/mock/session-preview-placeholder.svg'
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
  const normalized = normalizeSessionStatus(status)
  return (
    <span className={`tv-session-status tv-session-status--${normalized}`}>
      {getSessionStatusLabel(normalized)}
    </span>
  )
}

function SessionsLoading() {
  return (
    <section aria-label="Đang tải video" className="tv-session-grid" role="status">
      {[1, 2, 3].map((item) => (
        <div aria-hidden="true" className="tv-session-skeleton" key={item}>
          <div />
          <span />
          <span />
        </div>
      ))}
    </section>
  )
}

function EmptySessions() {
  return (
    <div className="tv-empty-state">
      <span className="tv-empty-state__icon"><Clapperboard aria-hidden="true" size={22} /></span>
      <h3>Chưa có video</h3>
      <p>Các video đã tải lên sẽ xuất hiện trong thư viện này.</p>
    </div>
  )
}

function DeleteSessionDialog({ session, busy, onCancel, onConfirm }) {
  const title = session.title || session.name || session._id
  return (
    <div className="tv-dialog-backdrop" role="alertdialog" aria-modal="true" aria-labelledby="delete-session-title">
      <section className="tv-confirm-dialog">
        <header className="tv-confirm-dialog__header">
          <span aria-hidden="true" className="tv-confirm-dialog__icon"><Trash2 size={19} /></span>
          <button aria-label="Đóng hộp thoại" className="tv-icon-button" disabled={busy} onClick={onCancel} type="button">
            <X aria-hidden="true" size={18} />
          </button>
        </header>
        <h3 id="delete-session-title">Xóa phiên video?</h3>
        <p>
          Bạn sắp xóa <strong>{title}</strong>. Thao tác này không thể hoàn tác.
        </p>
        <div className="tv-confirm-dialog__actions">
          <button className="tv-button-secondary" disabled={busy} onClick={onCancel} type="button">Hủy</button>
          <button className="tv-button-danger" disabled={busy} onClick={onConfirm} type="button">
            {busy && <LoaderCircle aria-hidden="true" className="tv-spin" size={16} />}
            {busy ? 'Đang xóa…' : 'Xóa video'}
          </button>
        </div>
      </section>
    </div>
  )
}

export default SessionsPage
