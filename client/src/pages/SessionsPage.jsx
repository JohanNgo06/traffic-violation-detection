import { services } from '../api/apiConfig.js'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, Clapperboard, LoaderCircle, Trash2, X } from 'lucide-react'
import { deleteSession, getSessions, isMockMode } from '../services/dashboardService.js'
import { getSessionStatusLabel, normalizeSessionStatus } from '../utils/sessionStatus.js'
import ListPager from '../components/ListPager.jsx'
import ViolationDialog from '../components/ViolationDialog.jsx'

const pageSize = 24

function SessionsPage() {
  const navigate = useNavigate()
  const [sessions, setSessions] = useState([])
  const [page, setPage] = useState(1)
  const start = (page - 1) * pageSize
  const [skipped, setSkipped] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [deleteError, setDeleteError] = useState('')
  const deleting = useRef(false)
  const list = useRef(null)
  const heading = useRef(null)
  const deletedIndex = useRef(null)
  const [deletingId, setDeletingId] = useState('')
  const [pendingDelete, setPendingDelete] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      setLoading(true)
      setError('')
      try {
        const data = await getSessions(controller.signal)
        if (!controller.signal.aborted) {
          setSessions(data.items)
          setSkipped(data.skipped)
        }
      } catch (requestError) {
        if (!controller.signal.aborted) {
          setError(requestError.message || 'Không thể tải danh sách video.')
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    load()
    return () => {
      controller.abort()
      deleting.current = false
    }
  }, [])

  useLayoutEffect(() => {
    if (deletedIndex.current == null) return
    const buttons = list.current?.querySelectorAll('.tv-session-card__violations')
    const target = buttons?.[Math.min(deletedIndex.current, buttons.length - 1)] ?? heading.current
    target?.focus()
    deletedIndex.current = null
  }, [sessions])

  async function handleDelete(session) {
    if (deleting.current) return
    deleting.current = true
    setDeletingId(session._id)
    setDeleteError('')
    try {
      const result = await deleteSession(session._id)
      // API hiện trả message sau khi xóa phiên và các vi phạm liên quan.
      if (!result || result.success === false ||
          (result.success !== true && !(typeof result.message === 'string' && result.message.trim()))) {
        throw new Error('Máy chủ chưa xác nhận xóa video. Hãy kiểm tra lại thư viện.')
      }
      if (!deleting.current) return
      deletedIndex.current = sessions.indexOf(session) - start
      if (start > 0 && start === sessions.length - 1) {
        setPage(page - 1)
        deletedIndex.current = pageSize - 1
      }
      setSessions(current => current.filter(item => item._id !== session._id))
      setPendingDelete(null)
    } catch (requestError) {
      if (deleting.current) {
        setDeleteError(requestError.isAxiosError && !requestError.response
          ? 'Chưa xác nhận được kết quả xóa. Hãy kiểm tra lại thư viện trước khi thử lại.'
          : requestError.message || 'Không thể xóa phiên video. Vui lòng thử lại.')
      }
    } finally {
      if (deleting.current) setDeletingId('')
      deleting.current = false
    }
  }

  return (
    <div className="tv-management-page tv-sessions-page">
      <header className="tv-management-heading">
        <div>
          <p className="tv-management-kicker">Thư viện giám sát</p>
          <h2 className="tv-management-title" ref={heading} tabIndex={-1}>Video của tôi</h2>
          <p className="tv-management-description">Quản lý các phiên video và mở nhanh lịch sử vi phạm.</p>
        </div>
        {isMockMode && <span className="tv-mode-badge">Dữ liệu mô phỏng</span>}
      </header>

      {skipped > 0 && (
        <div className="tv-state-error-panel" role="alert">
          <AlertTriangle aria-hidden="true" size={18} />
          <p>Dữ liệu chưa đầy đủ. Không thể hiển thị {skipped} phiên do thiếu mã hoặc sai định dạng.</p>
        </div>
      )}

      {error && (
        <div className="tv-state-error-panel" role="alert">
          <span className="tv-state-error-panel__mark" aria-hidden="true">!</span>
          <div>
            <h3>Không thể tải thư viện video</h3>
            <p>{error}</p>
          </div>
        </div>
      )}

      <ListPager page={page} size={pageSize} total={sessions.length} onChange={setPage} />
      {loading ? (
        <SessionsLoading />
      ) : error && sessions.length === 0 ? null : sessions.length === 0 ? (
        <EmptySessions />
      ) : (
        <section ref={list} aria-label="Danh sách video" className="tv-session-grid">
          {sessions.slice(start, start + pageSize).map((session) => {
            const id = session._id
            const title = sessionTitle(session)
            const status = normalizeSessionStatus(session.status || session.processingStatus)
            const thumbnail = getThumbnailUrl(session.firstFrameUrl)
            return (
              <article className="tv-session-card" key={id}>
                <div className="tv-session-card__thumbnail">
                  <img
                    loading="lazy" decoding="async"
                    referrerPolicy="no-referrer"
                    alt={`Ảnh xem trước video ${title}`}
                    onError={({ currentTarget }) => {
                      const fallback = '/mock/session-preview-placeholder.svg'
                      if (currentTarget.getAttribute('src') !== fallback) currentTarget.src = fallback
                    }}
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
                    {typeof session.createdAt === 'string' && session.createdAt && (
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
                      onClick={() => {
                        setDeleteError('')
                        setPendingDelete(session)
                      }}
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
          error={deleteError}
          busy={deletingId === pendingDelete._id}
          onCancel={() => {
            if (!deleting.current) setPendingDelete(null)
          }}
          onConfirm={() => handleDelete(pendingDelete)}
        />
      )}
    </div>
  )
}

function sessionTitle(session) {
  return [session.title, session.name].find(value => typeof value === 'string' && value.trim()) || 'Phiên chưa đặt tên'
}

function getThumbnailUrl(path) {
  if (typeof path !== 'string' || !path.trim() || path === '/mock/evidence-placeholder.svg') {
    return '/mock/session-preview-placeholder.svg'
  }
  if (path.startsWith('/mock/')) return path
  return services.mediaUrl(path) || '/mock/session-preview-placeholder.svg'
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

function DeleteSessionDialog({ session, busy, error, onCancel, onConfirm }) {
  const cancel = useRef(null)
  const title = useRef(null)

  useLayoutEffect(() => {
    if (busy) title.current?.focus()
    else if (error) cancel.current?.focus()
  }, [busy, error])

  return (
    <ViolationDialog
      titleId="delete-session-title"
      descriptionId="delete-session-description"
      className="tv-confirm-dialog"
      initialFocus={cancel}
      onDismiss={onCancel}
    >
      <header className="tv-confirm-dialog__header">
        <span aria-hidden="true" className="tv-confirm-dialog__icon"><Trash2 size={19} /></span>
        <button aria-label="Đóng hộp thoại" className="tv-icon-button" disabled={busy} onClick={onCancel} type="button">
          <X aria-hidden="true" size={18} />
        </button>
      </header>
      <h3 id="delete-session-title" ref={title} tabIndex={-1}>Xóa phiên video?</h3>
      <p id="delete-session-description">
        Bạn sắp xóa <strong>{sessionTitle(session)}</strong> và tất cả vi phạm của phiên này.
        Thao tác này không thể hoàn tác.
      </p>
      <span className="sr-only" role="status">{busy ? 'Đang xóa video…' : ''}</span>
      {error && <p role="alert">Lỗi khi xóa video. {error}</p>}
      <div className="tv-confirm-dialog__actions">
        <button className="tv-button-secondary" ref={cancel} disabled={busy} onClick={onCancel} type="button">Hủy</button>
        <button className="tv-button-danger" disabled={busy} onClick={onConfirm} type="button">
          {busy && <LoaderCircle aria-hidden="true" className="tv-spin" size={16} />}
          {busy ? 'Đang xóa…' : error ? 'Thử xóa lại' : 'Xóa video'}
        </button>
      </div>
    </ViolationDialog>
  )
}

export default SessionsPage
