import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FileSpreadsheet, Layers, List, LoaderCircle, RotateCcw, Search } from 'lucide-react'
import { getViolationBundles } from '../api/violationApi.js'
import ViolationRecords from '../components/ViolationRecords.jsx'
import { getViolationsPage, isMockMode } from '../services/dashboardService.js'
import { loadHistoryPages } from '../services/violationPages.js'
import {
  filterHistory, inHistorySession, normalizeViolation, readBundle, vehicleLabels, violationLabels,
} from '../utils/violation.js'

function ViolationsPage() {
  const [searchParams] = useSearchParams()
  const sessionId = searchParams.get('sessionId') || ''
  return <ViolationHistory key={sessionId} sessionId={sessionId} />
}

function useHistoryData(sessionId, grouped) {
  const mode = grouped ? 'bundles' : 'violations'
  const [cache, setCache] = useState({})
  const result = cache[mode]
  const waiting = grouped && isMockMode

  useEffect(() => {
    if (result || waiting) return
    const controller = new AbortController()
    const request = grouped ? getViolationBundles : getViolationsPage
    const normalize = grouped ? readBundle : normalizeViolation
    async function load() {
      let next
      try {
        const rows = await loadHistoryPages(request, mode, sessionId, controller.signal)
        const items = rows.map(normalize).filter(item => inHistorySession(item, sessionId))
        next = { status: 'ready', items }
      } catch (error) {
        const unsupported = grouped && [404, 405, 501].includes(error.response?.status)
        next = { status: unsupported ? 'waiting' : 'error' }
      }
      if (!controller.signal.aborted) setCache(current => ({ ...current, [mode]: next }))
    }
    load()
    return () => controller.abort()
  }, [grouped, mode, result, sessionId, waiting])

  return {
    status: waiting ? 'waiting' : result?.status ?? 'loading',
    items: result?.items,
    invalidate: () => setCache({}),
    retry: () => setCache(current => ({ ...current, [mode]: undefined })),
  }
}

function ViolationHistory({ sessionId }) {
  const [grouped, setGrouped] = useState(false)
  const [search, setSearch] = useState('')
  const [vehicleType, setVehicleType] = useState('')
  const [violationType, setViolationType] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState(false)
  const [notice, setNotice] = useState('')
  const switchRef = useRef(null)
  const { status, items, retry, invalidate } = useHistoryData(sessionId, grouped)
  const filtered = useMemo(() => filterHistory(items ?? [], {
    sessionId, search, vehicleType, violationType,
  }), [items, sessionId, search, vehicleType, violationType])

  const blockedGroup = grouped && filtered.some(group => group.issue)
  const count = items && filtered.length < items.length
    ? `${filtered.length} / ${items.length}`
    : filtered.length

  function reviewed(reviewStatus) {
    setNotice(reviewStatus === 'VERIFIED' ? 'Đã duyệt biên bản.' : 'Đã từ chối biên bản.')
    // Tải lại chế độ đang xem. Chế độ còn lại sẽ lấy dữ liệu mới khi mở.
    invalidate()
    requestAnimationFrame(() => switchRef.current?.querySelector('[aria-pressed="true"]')?.focus())
  }

  function changeView(nextGrouped) {
    setNotice('')
    setGrouped(nextGrouped)
    setExportError(false)
  }

  function clearFilters() {
    setSearch('')
    setVehicleType('')
    setViolationType('')
  }

  async function exportExcel() {
    if (!filtered.length || exporting || blockedGroup) return
    setExportError(false)
    setExporting(true)
    try {
      const { downloadViolationWorkbook } = await import('../utils/violationExcel.js')
      downloadViolationWorkbook(filtered, grouped)
    } catch {
      setExportError(true)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="tv-management-page tv-violations-page">
      <header className="tv-management-heading">
        <div>
          <p className="tv-management-kicker">Sự kiện giao thông</p>
          <h2 className="tv-management-title">Lịch sử vi phạm</h2>
          <p className="tv-management-description">
            Tra cứu từng biên bản hoặc xem các lỗi trong cùng một lượt xe.
          </p>
        </div>
        <div className="tv-management-heading__meta">
          {sessionId && <span className="tv-context-chip">Phiên {sessionId}</span>}
          {isMockMode && <span className="tv-mode-badge">Dữ liệu mô phỏng</span>}
          <button
            className="tv-button tv-button-primary tv-history-export"
            disabled={!filtered.length || exporting || blockedGroup}
            onClick={exportExcel}
            type="button"
          >
            {exporting ? <LoaderCircle className="motion-safe:animate-spin" size={17} /> : <FileSpreadsheet size={17} />}
            {exporting ? 'Đang xuất Excel…' : 'Xuất Excel (.xlsx)'}
          </button>
        </div>
      </header>
      {blockedGroup && (
        <div className="tv-state-error-panel" role="alert">
          Không thể xuất toàn bộ kết quả. Hãy kiểm tra các nhóm có cảnh báo hoặc thu hẹp bộ lọc.
          <button className="tv-evidence-button" type="button" onClick={retry}>Tải lại</button>
        </div>
      )}
      {exportError && (
        <div className="tv-state-error-panel" role="alert">
          Không thể tạo tệp Excel. Vui lòng thử lại hoặc thu hẹp bộ lọc.
        </div>
      )}

      <fieldset disabled={exporting} aria-label="Bộ lọc vi phạm" className="tv-filter-panel">
        <label className="tv-filter-field tv-filter-field--search">
          <span>Tìm kiếm</span>
          <span className="tv-filter-input-wrap">
            <Search aria-hidden="true" size={16} />
            <input
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Biển số, Track ID hoặc phiên"
              type="search"
              value={search}
            />
          </span>
        </label>
        <FilterSelect label="Phương tiện" value={vehicleType} onChange={setVehicleType} options={Object.entries(vehicleLabels)} />
        <FilterSelect label="Loại vi phạm" value={violationType} onChange={setViolationType} options={Object.entries(violationLabels)} />
        <button className="tv-filter-clear" onClick={clearFilters} type="button">
          <RotateCcw aria-hidden="true" size={15} />
          Xóa bộ lọc
        </button>
      </fieldset>

      <div className="tv-history-switchbar">
        <div ref={switchRef} className="tv-history-switch" role="group" aria-label="Chế độ xem lịch sử">
          <button type="button" aria-pressed={!grouped} disabled={exporting} onClick={() => changeView(false)}>
            <List aria-hidden="true" size={16} /> Danh sách biên bản
          </button>
          <button type="button" aria-pressed={grouped} disabled={exporting} onClick={() => changeView(true)}>
            <Layers aria-hidden="true" size={16} /> Gom theo lượt xe
          </button>
        </div>
        <span role="status">
          {items && `${count} ${grouped ? 'lượt xe' : 'biên bản'}`}
        </span>
      </div>
      {notice && <p className="tv-review-notice" role="status">{notice}</p>}
      {filtered.length ? (
        <ViolationRecords
          key={JSON.stringify([grouped, search, vehicleType, violationType])}
          items={filtered} grouped={grouped} onReviewed={reviewed}
        />
      ) : (
        <HistoryState status={status} grouped={grouped} hasItems={items?.length > 0} retry={retry} />
      )}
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

function HistoryState({ status, grouped, hasItems, retry }) {
  const subject = grouped ? 'nhóm vi phạm' : 'danh sách biên bản'
  if (status === 'loading') {
    return (
      <section className="tv-violation-table-panel" role="status">
        <p className="px-4 pt-4 text-sm text-traffic-secondary">Đang tải {subject}…</p>
        {[1, 2, 3].map(key => <div key={key} className={`tv-loading-row ${grouped ? 'h-32' : ''}`} />)}
      </section>
    )
  }
  if (status === 'error') {
    return (
      <div className="tv-state-error-panel" role="alert">
        <span className="tv-state-error-panel__mark" aria-hidden="true">!</span>
        <div>
          <h3>Không thể tải {subject}</h3>
          <p>Chưa nhận đủ dữ liệu hợp lệ để hiển thị hoặc xuất Excel.</p>
          <button className="tv-evidence-button mt-3" type="button" onClick={retry}>Thử lại</button>
        </div>
      </div>
    )
  }
  const waiting = status === 'waiting'
  const Icon = grouped ? Layers : List
  let title = grouped ? 'Chưa có lượt xe nào mắc từ hai lỗi' : 'Chưa có biên bản'
  let message = 'Chưa ghi nhận vi phạm trong phạm vi này.'
  if (waiting) {
    title = 'Gom theo lượt xe đang chờ tích hợp'
    message = isMockMode
      ? 'Chế độ mô phỏng chưa có dữ liệu nhóm. Bạn vẫn có thể xem danh sách biên bản.'
      : 'Máy chủ chưa hỗ trợ nhóm vi phạm. Bạn vẫn có thể xem danh sách biên bản.'
  } else if (hasItems) {
    title = grouped ? 'Không tìm thấy nhóm phù hợp' : 'Không tìm thấy biên bản phù hợp'
    message = 'Thử thay đổi từ khóa hoặc bộ lọc.'
  } else if (grouped) {
    message = 'Mỗi nhóm gồm các lỗi của cùng một lượt xe trong một video.'
  }
  return (
    <div className="tv-empty-state" role="status">
      <span className="tv-empty-state__icon"><Icon aria-hidden="true" size={22} /></span>
      <h3>{title}</h3>
      <p>{message}</p>
      {waiting && !isMockMode && <button className="tv-evidence-button mt-3" type="button" onClick={retry}>Thử lại</button>}
    </div>
  )
}

export default ViolationsPage
