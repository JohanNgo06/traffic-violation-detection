import { useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Clock3, Film, ImageOff, ScanSearch, X } from 'lucide-react'
import { getEvidenceUrl } from '../api/violationApi.js'
import { violationTones, formatVnd, vehicleLabels, violationLabels } from '../utils/violation.js'
import { reviewLabel } from '../utils/violationReview.js'
import ViolationDetailModal from './ViolationDetailModal.jsx'
import ViolationDialog from './ViolationDialog.jsx'


const seconds = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 })

function TimelinePhoto({ path }) {
  const [failed, setFailed] = useState(false)
  const url = getEvidenceUrl(path)
  return url && !failed ? (
    <img src={url} loading="lazy" referrerPolicy="no-referrer" alt="Ảnh bằng chứng" onError={() => setFailed(true)} />
  ) : (
    <span><ImageOff size={17} />{url ? 'Lỗi tải ảnh' : 'Thiếu ảnh'}</span>
  )
}

function HistoryEvent({ item, onView }) {
  const photo = item.cropImageUrl || item.fullImageUrl || item.plateImageUrl
  const title = Object.hasOwn(violationLabels, item.violationType)
    ? violationLabels[item.violationType] : item.violationType
  return (
    <li data-tone={violationTones[item.violationType]}>
      <div className="tv-fleet-event-top">
        <h4>{title}</h4>
        <span>{item.time?.label ?? 'Chưa rõ thời gian thực'}</span>
      </div>
      <div className="tv-fleet-event-card">
        <div className="tv-fleet-photo"><TimelinePhoto key={photo} path={photo} /></div>
        <div className="tv-fleet-event-info">
          <h5><Film size={14} aria-hidden="true" />{item.sessionTitle || 'Chưa có tên video'}</h5>
          <p>Mã phiên <code>{item.sessionId || 'Chưa xác định'}</code></p>
          <div className="tv-fleet-event-meta">
            <span><Clock3 size={13} aria-hidden="true" />{item.timestampInVideo === null ? 'Chưa rõ mốc video' : `${seconds.format(item.timestampInVideo)} giây trong video`}</span>
            {item.trackId && <span>Track ID {item.trackId}</span>}
          </div>
        </div>
        <div className="tv-fleet-event-bottom">
          <div>
            <strong>{formatVnd(item.fineAmount) ?? 'Chưa xác định mức phạt'}</strong>
            <span className="tv-review-status" data-status={item.reviewStatus}>{reviewLabel(item.reviewStatus)}</span>
          </div>
          <button type="button" className="tv-evidence-button" onClick={() => onView(item)}>
            <ScanSearch aria-hidden="true" size={15} /> Xem chi tiết
          </button>
        </div>
      </div>
    </li>
  )
}

function VehicleTimeline({ resource, onView }) {
  const { data, error, retry } = resource
  if (error) {
    const messages = {
      forbidden: 'Tài khoản không có quyền xem lịch sử phương tiện này.',
      unsupported: 'Chưa có API lịch sử hoặc máy chủ không còn tìm thấy biển số này.',
      failed: 'Không thể tải đầy đủ lịch sử phương tiện.',
    }
    return (
      <div className="tv-fleet-state" role="alert">
        <p>{messages[error]}</p>
        {error !== 'forbidden' && <button className="tv-evidence-button" type="button" onClick={retry}>Thử lại</button>}
      </div>
    )
  }
  if (!data) return <p className="tv-fleet-loading" role="status">Đang tải lịch sử qua các video…</p>
  if (!data.history.length) return <p className="tv-fleet-state" role="status">Chưa có sự kiện trong lịch sử phương tiện.</p>
  return (
    <>
      <div className="tv-fleet-timeline-heading">
        <h3>Lịch sử vi phạm</h3>
        <span>{data.ordered ? 'Mới nhất trước' : 'Theo thứ tự máy chủ'}</span>
      </div>
      <ol className="tv-fleet-timeline">
        {data.history.map((item, index) => (
          <HistoryEvent key={item.id || index} item={item} onView={onView} />
        ))}
      </ol>
    </>
  )
}

export default function VehicleHistoryDrawer({
  plate, vehicle, resource, notice, onClose, onPrevious, onNext, onReviewed,
}) {
  const [selected, setSelected] = useState(null)
  const closeRef = useRef(null)
  const summary = { ...vehicle, ...resource.data?.summary }

  return (
    <ViolationDialog titleId="vehicle-title" className="tv-fleet-drawer" onDismiss={onClose}>
      <header className="tv-fleet-drawer-head">
        <div>
          <p>Hồ sơ phương tiện</p>
          <h2 id="vehicle-title">{plate}</h2>
        </div>
        <div className="tv-fleet-drawer-actions">
          <button type="button" aria-label="Phương tiện trước" disabled={!onPrevious} onClick={onPrevious}><ChevronLeft size={18} /></button>
          <button type="button" aria-label="Phương tiện sau" disabled={!onNext} onClick={onNext}><ChevronRight size={18} /></button>
          <button type="button" aria-label="Đóng lịch sử" ref={closeRef} onClick={onClose}><X size={19} /></button>
        </div>
      </header>
      <div key={plate} className="tv-fleet-drawer-scroll" role="region" aria-label="Hồ sơ và lịch sử" tabIndex={0}>
        {notice && <p className="tv-review-notice" role="status">{notice}</p>}
        <dl className="tv-fleet-summary">
          <div><dt>Loại phương tiện</dt><dd>{vehicleLabels[summary.type] || 'Chưa rõ loại xe'}</dd></div>
          <div><dt>Số lần vi phạm</dt><dd>{summary.count?.toLocaleString('vi-VN') ?? 'Chưa xác định'}</dd></div>
          <div><dt>Tiền phạt tích lũy</dt><dd>{formatVnd(summary.fine) ?? 'Chưa xác định'}</dd></div>
          <div><dt>Vi phạm gần nhất</dt><dd>{summary.last?.label ?? 'Chưa có thời gian'}</dd></div>
        </dl>
        <VehicleTimeline resource={resource} onView={setSelected} />
      </div>
      {selected && (
        <ViolationDetailModal
          item={selected}
          onClose={() => setSelected(null)}
          onReviewed={status => {
            setSelected(null)
            onReviewed(status)
            requestAnimationFrame(() => closeRef.current?.focus())
          }}
        />
      )}
    </ViolationDialog>
  )
}
