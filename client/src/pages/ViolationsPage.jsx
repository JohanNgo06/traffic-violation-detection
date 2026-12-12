import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Eye, ImageOff, RotateCcw, Search, X } from 'lucide-react'
import { getViolations, isMockMode } from '../services/dashboardService.js'

const vehicleLabels = {
  motorbike: 'Xe máy',
  car: 'Ô tô',
  truck: 'Xe tải',
  bus: 'Xe buýt',
}

const vehicleStyles = {
  motorbike: 'tv-vehicle-badge--motorbike',
  car: 'tv-vehicle-badge--car',
  truck: 'tv-vehicle-badge--truck',
  bus: 'tv-vehicle-badge--bus',
}

const violationLabels = {
  RED_LIGHT: 'Vượt đèn đỏ',
  WRONG_LANE: 'Đi sai làn',
  WRONG_WAY: 'Đi ngược chiều',
  SPEEDING: 'Chạy quá tốc độ',
}

const violationStyles = {
  RED_LIGHT: 'tv-violation-badge--red-light',
  WRONG_LANE: 'tv-violation-badge--wrong-lane',
  WRONG_WAY: 'tv-violation-badge--wrong-way',
  SPEEDING: 'tv-violation-badge--speeding',
}

function ViolationsPage() {
  const [searchParams] = useSearchParams()
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [vehicleType, setVehicleType] = useState('')
  const [violationType, setViolationType] = useState('')
  const [selected, setSelected] = useState(null)
  const sessionId = searchParams.get('sessionId') || ''

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError('')
      try {
        const data = await getViolations({ sessionId })
        if (active) setItems(data)
      } catch (requestError) {
        if (active) setError(requestError.message || 'Không thể tải danh sách vi phạm.')
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => { active = false }
  }, [sessionId])

  const filtered = useMemo(() => items.filter((item) => {
    if (vehicleType && item.vehicleType !== vehicleType) return false
    if (violationType && item.violationType !== violationType) return false
    const needle = search.trim().toLowerCase()
    if (!needle) return true
    return [
      item.trackId,
      item.sessionId,
      vehicleLabels[item.vehicleType],
      violationLabels[item.violationType],
    ].some((value) => String(value || '').toLowerCase().includes(needle))
  }), [items, search, vehicleType, violationType])

  function clearFilters() {
    setSearch('')
    setVehicleType('')
    setViolationType('')
  }

  return (
    <div className="tv-management-page tv-violations-page">
      <header className="tv-management-heading">
        <div>
          <p className="tv-management-kicker">Sự kiện giao thông</p>
          <h2 className="tv-management-title">Lịch sử vi phạm</h2>
          <p className="tv-management-description">
            Tra cứu phương tiện và bằng chứng theo từng sự kiện.
          </p>
        </div>
        <div className="tv-management-heading__meta">
          {sessionId && <span className="tv-context-chip">Phiên {sessionId}</span>}
          {isMockMode && <span className="tv-mode-badge">Dữ liệu mô phỏng</span>}
        </div>
      </header>

      <section aria-label="Bộ lọc vi phạm" className="tv-filter-panel">
        <label className="tv-filter-field tv-filter-field--search">
          <span>Tìm kiếm</span>
          <span className="tv-filter-input-wrap">
            <Search aria-hidden="true" size={16} />
            <input
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Mã phương tiện, phiên hoặc loại vi phạm"
              value={search}
            />
          </span>
        </label>
        <FilterSelect
          label="Phương tiện"
          value={vehicleType}
          onChange={setVehicleType}
          options={[
            ['motorbike', 'Xe máy'],
            ['car', 'Ô tô'],
            ['truck', 'Xe tải'],
            ['bus', 'Xe buýt'],
          ]}
        />
        <FilterSelect
          label="Loại vi phạm"
          value={violationType}
          onChange={setViolationType}
          options={[
            ['RED_LIGHT', 'Vượt đèn đỏ'],
            ['WRONG_LANE', 'Đi sai làn'],
            ['WRONG_WAY', 'Đi ngược chiều'],
            ['SPEEDING', 'Chạy quá tốc độ'],
          ]}
        />
        <button className="tv-filter-clear" onClick={clearFilters} type="button">
          <RotateCcw aria-hidden="true" size={15} />
          <span>Xóa bộ lọc</span>
        </button>
      </section>

      {error && (
        <div className="tv-state-error-panel" role="alert">
          <span className="tv-state-error-panel__mark" aria-hidden="true">!</span>
          <div>
            <h3>Không thể tải lịch sử vi phạm</h3>
            <p>{error}</p>
          </div>
        </div>
      )}

      {loading ? (
        <LoadingTable />
      ) : error ? null : filtered.length === 0 ? (
        <EmptyState hasUnfilteredItems={items.length > 0} />
      ) : (
        <section className="tv-violation-table-panel">
          <header className="tv-table-panel-heading">
            <div>
              <h3>Các sự kiện đã ghi nhận</h3>
              <p>{filtered.length === items.length ? `${items.length} sự kiện` : `${filtered.length} / ${items.length} sự kiện`}</p>
            </div>
            {sessionId && <span className="tv-context-chip">Đang lọc theo phiên</span>}
          </header>
          <div className="tv-violation-table-scroll">
            <table className="tv-violation-table">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Mã phương tiện</th>
                  <th scope="col">Loại xe</th>
                  <th scope="col">Vi phạm</th>
                  <th scope="col">Thời điểm</th>
                  <th scope="col">Mã phiên</th>
                  <th scope="col"><span className="tv-sr-only">Thao tác</span></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item, index) => (
                  <tr key={`${item.trackId}-${item.sessionId}-${index}`}>
                    <td className="tv-violation-table__index">{index + 1}</td>
                    <td className="tv-violation-table__track">{item.trackId || 'Không rõ'}</td>
                    <td><VehicleBadge type={item.vehicleType} /></td>
                    <td><ViolationBadge type={item.violationType} /></td>
                    <td className="tv-violation-table__timestamp">
                      {Number.isFinite(Number(item.timestampInVideo)) ? `${Number(item.timestampInVideo).toFixed(1)} giây` : 'Không rõ'}
                    </td>
                    <td className="tv-violation-table__session" title={item.sessionId}>{item.sessionId || 'Không rõ'}</td>
                    <td>
                      <button
                        className="tv-evidence-button"
                        onClick={() => setSelected(item)}
                        type="button"
                      >
                        <Eye aria-hidden="true" size={15} />
                        <span>Xem bằng chứng</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {selected && <EvidenceModal item={selected} onClose={() => setSelected(null)} />}
    </div>
  )
}

function FilterSelect({ label, value, onChange, options }) {
  return (
    <label className="tv-filter-field">
      <span>{label}</span>
      <select onChange={(event) => onChange(event.target.value)} value={value}>
        <option value="">Tất cả</option>
        {options.map(([optionValue, labelText]) => (
          <option key={optionValue} value={optionValue}>{labelText}</option>
        ))}
      </select>
    </label>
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

function EvidenceModal({ item, onClose }) {
  const fullUrl = getEvidenceUrl(item.fullImageUrl)
  const cropUrl = getEvidenceUrl(item.cropImageUrl)
  const [fullError, setFullError] = useState(false)
  const [cropError, setCropError] = useState(false)

  return (
    <div className="tv-dialog-backdrop" role="dialog" aria-modal="true" aria-labelledby="evidence-dialog-title">
      <div className="tv-evidence-dialog">
        <header className="tv-evidence-dialog__header">
          <div>
            <p className="tv-management-kicker">Bằng chứng sự kiện</p>
            <h3 id="evidence-dialog-title">Phương tiện {item.trackId || 'không rõ'}</h3>
          </div>
          <button aria-label="Đóng" className="tv-icon-button" onClick={onClose} type="button">
            <X aria-hidden="true" size={19} />
          </button>
        </header>
        <div className="tv-evidence-dialog__images">
          <EvidenceImage
            label="Ảnh toàn cảnh"
            src={fullError ? '/mock/evidence-placeholder.svg' : fullUrl}
            onError={() => setFullError(true)}
          />
          <EvidenceImage
            label="Ảnh cắt phương tiện"
            src={cropError ? '/mock/evidence-placeholder.svg' : cropUrl}
            onError={() => setCropError(true)}
          />
        </div>
        <section aria-label="Thông tin vi phạm" className="tv-evidence-details">
          <Info label="Loại vi phạm"><ViolationBadge type={item.violationType} /></Info>
          <Info label="Phương tiện"><VehicleBadge type={item.vehicleType} /></Info>
          <Info label="Thời điểm" value={Number.isFinite(Number(item.timestampInVideo)) ? `${Number(item.timestampInVideo).toFixed(1)} giây` : 'Không rõ'} />
          <Info label="Mã phiên" value={item.sessionId || 'Không rõ'} />
        </section>
      </div>
    </div>
  )
}

function EvidenceImage({ label, src, onError }) {
  return (
    <figure className="tv-evidence-media">
      <figcaption>{label}</figcaption>
      <button
        aria-label={`Mở ${label} kích thước đầy đủ`}
        className="tv-evidence-media__image"
        onClick={() => window.open(src, '_blank', 'noopener,noreferrer')}
        type="button"
      >
        <img alt={label} onError={onError} src={src} />
      </button>
    </figure>
  )
}

function getEvidenceUrl(path) {
  if (!path) return '/mock/evidence-placeholder.svg'
  if (path.startsWith('http')) return path
  return `http://localhost:5000${path.startsWith('/') ? '' : '/'}${path}`
}

function Info({ label, value, children }) {
  return (
    <div className="tv-evidence-details__item">
      <p>{label}</p>
      <div>{children || value}</div>
    </div>
  )
}

function LoadingTable() {
  return (
    <section className="tv-violation-table-panel" aria-label="Đang tải vi phạm" role="status">
      <div className="tv-loading-row" />
      <div className="tv-loading-row" />
      <div className="tv-loading-row" />
      <div className="tv-loading-row" />
    </section>
  )
}

function EmptyState({ hasUnfilteredItems }) {
  return (
    <div className="tv-empty-state">
      <span className="tv-empty-state__icon"><ImageOff aria-hidden="true" size={22} /></span>
      <h3>{hasUnfilteredItems ? 'Không tìm thấy vi phạm phù hợp' : 'Chưa có vi phạm'}</h3>
      <p>
        {hasUnfilteredItems
          ? 'Thử thay đổi từ khóa hoặc bộ lọc để xem thêm sự kiện.'
          : 'Chưa có sự kiện vi phạm nào được ghi nhận trong phạm vi này.'}
      </p>
    </div>
  )
}

export default ViolationsPage
