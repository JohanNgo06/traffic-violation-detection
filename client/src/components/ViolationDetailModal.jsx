import { useEffect, useRef, useState } from 'react'
import { Check, ImageOff, Printer, RotateCcw, X, ZoomIn } from 'lucide-react'
import { getEvidenceUrl, updateViolation } from '../api/violationApi.js'
import { isMockMode } from '../services/dashboardService.js'
import { formatVnd, vehicleLabels, violationLabels } from '../utils/violation.js'
import { requestMessage, reviewConfirmed, reviewLabel, reviewPayload } from '../utils/violationReview.js'
import ViolationDialog from './ViolationDialog.jsx'
import ReportLauncher from './ReportLauncher.jsx'

function Evidence({ label, path, onZoom }) {
  const [failed, setFailed] = useState(false)
  const url = getEvidenceUrl(path)
  return (
    <figure className="tv-evidence-media">
      <figcaption>{label}</figcaption>
      {!url || failed ? (
        <div className="tv-evidence-media__image tv-review-missing">
          <ImageOff size={20} /> {failed ? 'Không tải được ảnh' : 'Chưa có ảnh'}
        </div>
      ) : (
        <button
          className="tv-evidence-media__image"
          aria-label={`Phóng to ${label}`}
          type="button"
          onClick={() => onZoom({ label, url })}
        >
          <img referrerPolicy="no-referrer" src={url} alt={label} onError={() => setFailed(true)} />
          <ZoomIn size={18} />
        </button>
      )}
    </figure>
  )
}

function ReviewConfirmation({ action, saving, onCancel, onConfirm }) {
  const discard = action === 'discard'
  const approve = action.reviewStatus === 'VERIFIED'
  const title = discard ? 'Bỏ chỉnh sửa chưa lưu?' : approve ? 'Duyệt biên bản?' : 'Từ chối biên bản?'
  return (
    <ViolationDialog titleId="review-confirm-title" className="tv-review-confirm" onDismiss={onCancel}>
      <h3 id="review-confirm-title">{title}</h3>
      <p>{discard
        ? 'Biển số đang chỉnh sửa sẽ không được lưu.'
        : `Biển số gửi hậu kiểm là ${action.licensePlate || 'chưa rõ biển'}. Trạng thái mới sẽ là “${reviewLabel(action.reviewStatus)}”.`}</p>
      <div className="tv-review-actions">
        <button type="button" className="tv-button tv-button-secondary" onClick={onCancel} disabled={saving}>
          {discard ? 'Tiếp tục sửa' : 'Hủy'}
        </button>
        <button
          type="button"
          className={`tv-button ${approve ? 'tv-button-primary' : 'tv-button-danger'}`}
          onClick={onConfirm}
          disabled={saving}
        >
          {saving ? 'Đang gửi…' : discard ? 'Bỏ chỉnh sửa' : approve ? 'Xác nhận duyệt' : 'Xác nhận từ chối'}
        </button>
      </div>
    </ViolationDialog>
  )
}

export default function ViolationDetailModal({ item, onClose, onReviewed }) {
  const [original] = useState(item.plate ?? '')
  const [draft, setDraft] = useState(original)
  const [action, setAction] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [zoom, setZoom] = useState(null)
  const [report, setReport] = useState(false)
  const inFlight = useRef(false)
  useEffect(() => () => { inFlight.current = false }, [])
  const plateInput = useRef(null)
  const dirty = draft !== original
  const unavailable = isMockMode || !item.id

  function dismiss() {
    if (inFlight.current) return
    if (dirty) setAction('discard')
    else onClose()
  }

  function ask(status) {
    if (unavailable || inFlight.current) return
    setError('')
    try {
      setAction(reviewPayload(draft, status))
    } catch (err) {
      setError(err.message)
      plateInput.current?.focus()
    }
  }

  async function confirm() {
    if (inFlight.current) return
    if (action === 'discard') return onClose()
    if (unavailable || !action) return
    inFlight.current = true
    setSaving(true)
    try {
      const response = await updateViolation(item.id, action)
      if (!inFlight.current) return
      if (!reviewConfirmed(response, item, action)) {
        setError('Máy chủ chưa xác nhận thay đổi. Hãy kiểm tra lại trước khi gửi tiếp.')
        return
      }
      onReviewed(action.reviewStatus)
    } catch (err) {
      if (!inFlight.current) return
      setError(err.isAxiosError && !err.response
        ? 'Chưa xác nhận được kết quả hậu kiểm. Hãy kiểm tra lại hồ sơ trước khi gửi tiếp.'
        : requestMessage(err, 'Lưu hậu kiểm'))
    } finally {
      if (inFlight.current) {
        inFlight.current = false
        setSaving(false)
        setAction(null)
      }
    }
  }

  const details = [
    ['Phương tiện', vehicleLabels[item.vehicleType] || item.vehicleType],
    ['Track ID', item.trackId],
    ['Thời điểm trong video', item.timestampInVideo === null ? null : `${item.timestampInVideo} giây`],
    ['Số lần vi phạm', item.violationCount],
    ['Tiền phạt', formatVnd(item.fineAmount) ?? 'Chưa xác định mức phạt'],
    ['Mã phiên', item.sessionId],
    ['Tên phiên', item.sessionTitle],
  ]

  return (
    <ViolationDialog titleId="detail-title" className="tv-evidence-dialog" onDismiss={dismiss}>
      <header className="tv-evidence-dialog__header">
        <div>
          <p className="tv-management-kicker">Hậu kiểm bằng chứng</p>
          <h3 id="detail-title">{violationLabels[item.violationType] || item.violationType}</h3>
        </div>
        <span className="tv-review-status" data-status={item.reviewStatus}>{reviewLabel(item.reviewStatus)}</span>
        <button aria-label="Đóng" type="button" className="tv-icon-button" onClick={dismiss} disabled={saving}>
          <X size={19} />
        </button>
      </header>
      <div className="tv-review-scroll">
        <div className="tv-evidence-dialog__images">
          <Evidence label="Ảnh toàn cảnh" path={item.fullImageUrl} onZoom={setZoom} />
          <Evidence label="Ảnh phương tiện" path={item.cropImageUrl} onZoom={setZoom} />
          <Evidence label="Ảnh biển số" path={item.plateImageUrl} onZoom={setZoom} />
        </div>
        <div className="tv-review-editor">
          <div>
            <p>Biển số khi mở biên bản</p>
            <strong>{original || 'Chưa rõ biển'}</strong>
          </div>
          <label htmlFor="review-plate">Hiệu chỉnh biển số OCR</label>
          <div>
            <input
              id="review-plate"
              ref={plateInput}
              value={draft}
              onChange={event => { setDraft(event.target.value); setError('') }}
              placeholder="Chưa rõ biển"
              autoComplete="off"
              spellCheck={false}
              disabled={saving || unavailable}
            />
            <button type="button" className="tv-icon-button" aria-label="Khôi phục biển số ban đầu"
              disabled={!dirty || saving} onClick={() => {
                setDraft(original)
                setError('')
                plateInput.current?.focus()
              }}>
              <RotateCcw size={16} />
            </button>
          </div>
        </div>
        <dl className="tv-evidence-details">
          {details.map(([label, value]) => (
            <div className="tv-evidence-details__item" key={label}>
              <dt>{label}</dt>
              <dd>{value === '' || value == null ? 'Chưa có dữ liệu' : value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <footer className="tv-review-footer">
        {unavailable && <p>{isMockMode
          ? 'Chế độ mô phỏng chỉ hỗ trợ xem. Hậu kiểm và báo cáo đang chờ tích hợp.'
          : 'Thiếu ID vi phạm để gửi hậu kiểm và lấy báo cáo.'}</p>}
        {dirty && <p>Biển số chưa lưu. Bản in chỉ sử dụng dữ liệu đã lưu trên máy chủ.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="tv-review-actions">
          <button className="tv-button tv-button-secondary" type="button" disabled={saving || unavailable} onClick={() => setReport(true)}>
            <Printer size={16} /> In / Lưu PDF
          </button>
          <button className="tv-button tv-button-danger" type="button" disabled={saving || unavailable} onClick={() => ask('REJECTED')}>
            <X size={16} /> Từ chối
          </button>
          <button className="tv-button tv-button-primary" type="button" disabled={saving || unavailable} onClick={() => ask('VERIFIED')}>
            <Check size={16} /> Duyệt biên bản
          </button>
        </div>
      </footer>
      {action && <ReviewConfirmation action={action} saving={saving} onCancel={() => {
        if (!inFlight.current) setAction(null)
      }} onConfirm={confirm} />}
      {zoom && (
        <ViolationDialog titleId="zoom-title" className="tv-review-zoom" onDismiss={() => setZoom(null)}>
          <header className="tv-evidence-dialog__header">
            <h3 id="zoom-title">{zoom.label}</h3>
            <button type="button" className="tv-icon-button" aria-label="Đóng ảnh" onClick={() => setZoom(null)}><X size={19} /></button>
          </header>
          <img referrerPolicy="no-referrer" src={zoom.url} alt={zoom.label} />
        </ViolationDialog>
      )}
      {report && <ReportLauncher item={item} onClose={() => setReport(false)} />}
    </ViolationDialog>
  )
}
