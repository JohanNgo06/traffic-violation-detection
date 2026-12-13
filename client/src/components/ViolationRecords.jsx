import { useState } from 'react'
import ListPager from './ListPager.jsx'
import { Eye, Printer } from 'lucide-react'
import { getEvidenceUrl } from '../api/violationApi.js'
import { reviewLabel } from '../utils/violationReview.js'
import ViolationDetailModal from './ViolationDetailModal.jsx'
import ReportLauncher from './ReportLauncher.jsx'
import { formatVnd, vehicleLabels, violationLabels } from '../utils/violation.js'

const vehicleStyles = {
  motorbike: 'tv-vehicle-badge--motorbike',
  car: 'tv-vehicle-badge--car',
  truck: 'tv-vehicle-badge--truck',
  bus: 'tv-vehicle-badge--bus',
}

const violationStyles = {
  RED_LIGHT: 'tv-violation-badge--red-light',
  WRONG_LANE: 'tv-violation-badge--wrong-lane',
  WRONG_WAY: 'tv-violation-badge--wrong-way',
  SPEEDING: 'tv-violation-badge--speeding',
}

export default function ViolationRecords({ items, grouped, onReviewed }) {
  const [page, setPage] = useState(1)
  const size = grouped ? 20 : 50
  const start = (page - 1) * size
  const visible = items.slice(start, start + size)
  const [selected, setSelected] = useState(null)
  const [reportGroup, setReportGroup] = useState(null)
  return (
    <>
      <ListPager page={page} size={size} total={items.length} onChange={setPage} />
      {grouped ? (
        <section aria-label="Nhóm vi phạm theo lượt xe" className="tv-history-groups">
          <p>Nếu một lỗi khớp bộ lọc, danh sách hiển thị cả lượt xe.</p>
          {visible.map((group, index) => (
            <BundleCard key={group.bundleId ? 'group-' + group.bundleId : index} group={group} onView={setSelected} onReport={setReportGroup} />
          ))}
        </section>
      ) : (
        <ViolationTable items={visible} start={start} onView={setSelected} />
      )}
      {selected && <ViolationDetailModal item={selected} onClose={() => setSelected(null)} onReviewed={onReviewed} />}
      {reportGroup && <ReportLauncher group={reportGroup} onClose={() => setReportGroup(null)} />}
    </>
  )
}

function Plate({ plate }) {
  return plate
    ? <strong className="tv-history-plate">{plate}</strong>
    : <span className="tv-history-unknown">Chưa rõ biển</span>
}

function Fine({ amount }) {
  return amount === null
    ? <span className="tv-history-unknown">Chưa xác định mức phạt</span>
    : <strong className="tv-history-fine">{formatVnd(amount)}</strong>
}

function timeLabel(seconds) {
  return seconds === null ? 'Không rõ' : `${seconds} giây`
}

function EvidenceButton({ item, onView }) {
  return (
    <button className="tv-evidence-button" onClick={() => onView(item)} type="button">
      <Eye aria-hidden="true" size={15} />
      Xem bằng chứng
    </button>
  )
}

function ViolationTable({ items, onView, start }) {
  const showReview = items.some(item => item.reviewStatus)
  return (
    <section className="tv-violation-table-panel">
      <div className="tv-violation-table-scroll" tabIndex={0} role="region" aria-label="Bảng biên bản">
        <table className="tv-violation-table">
          <thead>
            <tr>
              <th scope="col">STT</th>
              <th scope="col">Biển số xe</th>
              <th scope="col">Loại xe</th>
              <th scope="col">Loại vi phạm</th>
              <th scope="col">Thời điểm</th>
              <th scope="col">Tiền phạt</th>
              <th scope="col">Mã phiên</th>
              {showReview && <th scope="col">Hậu kiểm</th>}
              <th scope="col"><span className="tv-sr-only">Thao tác</span></th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, index) => (
              <tr key={item.id || index}>
                <td className="tv-violation-table__index">{start + index + 1}</td>
                <td>
                  <Plate plate={item.plate} />
                  <div className="tv-history-track">Track ID {item.trackId || 'Không rõ'}</div>
                </td>
                <td><VehicleBadge type={item.vehicleType} /></td>
                <td><ViolationBadge type={item.violationType} /></td>
                <td className="tv-violation-table__timestamp">{timeLabel(item.timestampInVideo)}</td>
                <td><Fine amount={item.fineAmount} /></td>
                <td className="tv-violation-table__session">{item.sessionId || 'Không rõ'}</td>
                {showReview && (
                  <td>{item.reviewStatus
                    ? <span className="tv-review-status" data-status={item.reviewStatus}>{reviewLabel(item.reviewStatus)}</span>
                    : '—'}</td>
                )}
                <td><EvidenceButton item={item} onView={onView} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function BundleCard({ group, onView, onReport }) {
  const total = formatVnd(group.totalFineAmount)
  const url = getEvidenceUrl(group.cropImageUrl)
  return (
    <article className="tv-violation-table-panel tv-history-group">
      <header className="tv-history-group__header">
        {url && (
          <img
            referrerPolicy="no-referrer"
            key={url}
            className="tv-history-group__image"
            src={url}
            alt="Phương tiện vi phạm"
            loading="lazy"
            onError={event => { event.currentTarget.hidden = true }}
          />
        )}
        <div className="tv-history-group__identity">
          <h3>
            <Plate plate={group.plate} />
            <VehicleBadge type={group.vehicleType} />
          </h3>
          <p>Track ID {group.trackId || 'Không rõ'}{group.sessionTitle && ` · ${group.sessionTitle}`}</p>
          <p>Mã phiên <code>{group.sessionId || 'Chưa rõ'}</code></p>
        </div>
        <div className="tv-history-group__total">
          <p>{group.calculatedTotal && total !== null ? 'Tổng các lỗi' : 'Tổng tiền phạt'} · {group.violations.length} lỗi</p>
          {total === null
            ? <span className="tv-history-unknown">Chưa xác định tổng tiền phạt</span>
            : <strong>{total}</strong>}
          <button className="tv-evidence-button tv-group-print" type="button" disabled={Boolean(group.issue)} onClick={() => onReport(group)}>
            <Printer size={15} /> In / Lưu PDF
          </button>
        </div>
      </header>
      {group.issue && <p role="alert" className="tv-state-error-panel">{group.issue}</p>}
      <ol>
        {group.violations.map((item, index) => (
          <li key={index}>
            <div className="tv-group-review">
              <ViolationBadge type={item.violationType} />
              {group.issue && <Plate plate={item.plate} />}
              {item.reviewStatus && <span className="tv-review-status" data-status={item.reviewStatus}>{reviewLabel(item.reviewStatus)}</span>}
            </div>
            <span className="tv-violation-table__timestamp">{timeLabel(item.timestampInVideo)}</span>
            <Fine amount={item.fineAmount} />
            <EvidenceButton item={item} onView={onView} />
          </li>
        ))}
      </ol>
    </article>
  )
}

function VehicleBadge({ type }) {
  const label = vehicleLabels[type] || type || 'Không rõ'
  return <span className={`tv-vehicle-badge ${vehicleStyles[type] || ''}`}>{label}</span>
}

function ViolationBadge({ type }) {
  const label = violationLabels[type] || 'Vi phạm khác'
  return <span className={`tv-violation-badge ${violationStyles[type] || 'tv-violation-badge--other'}`}>{label}</span>
}
