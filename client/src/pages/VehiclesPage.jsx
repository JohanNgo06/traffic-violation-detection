import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight, Bike, Bus, CarFront, ChevronLeft, ChevronRight, FileStack, History,
  RefreshCw, Search, Truck, Wallet, X,
} from 'lucide-react'
import { getVehicleByPlate, getVehicles } from '../api/vehicleApi.js'
import VehicleHistoryDrawer from '../components/VehicleHistoryDrawer.jsx'
import { isMockMode } from '../services/dashboardService.js'
import { loadVehicleHistory, loadVehicles, plateKey } from '../services/vehicleData.js'
import { formatVnd, vehicleLabels } from '../utils/violation.js'
import './vehicles.css'

const pageSize = 10
const vehicleIcons = { motorbike: Bike, car: CarFront, truck: Truck, bus: Bus }

// Không truyền selection khi tải danh sách. null khi drawer đóng, mỗi lần mở có selection mới.
function useVehicleData(revision, selection) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)

  useEffect(() => {
    if (isMockMode || selection === null) return
    const controller = new AbortController()
    const { signal } = controller
    const request = selection
      ? loadVehicleHistory(getVehicleByPlate, selection.plate, signal)
      : loadVehicles(getVehicles, signal)
    function finish(next) {
      if (!signal.aborted) setResult({ ...next, selection, revision, attempt })
    }
    request.then(data => finish({ data })).catch(error => {
      const code = error.response?.status
      if (code === 403) finish({ error: 'forbidden' })
      else if ([404, 405, 501].includes(code)) finish({ error: 'unsupported' })
      else finish({ error: 'failed' })
    })
    return () => controller.abort()
  }, [selection, revision, attempt])

  const current = result?.revision === revision && result.selection === selection && result.attempt === attempt
  return {
    data: current ? result.data : null,
    error: isMockMode ? 'mock' : current ? result.error : null,
    retry: () => setAttempt(value => value + 1),
  }
}

function VehicleSearch({ search, onSearch, inputRef, disabled }) {
  return (
    <header className="tv-fleet-hero">
      <div className="tv-fleet-intro">
        <h2>Phương tiện tái phạm</h2>
        <p>Tra cứu các xe có từ hai lần vi phạm và xem lịch sử qua từng video.</p>
        <div className="tv-fleet-search">
          <Search size={19} aria-hidden="true" />
          <input
            type="search"
            ref={inputRef}
            value={search}
            onChange={event => onSearch(event.target.value)}
            disabled={disabled}
            placeholder="Tìm theo biển số xe"
            aria-label="Tìm theo biển số xe"
            autoComplete="off"
            spellCheck={false}
          />
          {search && (
            <button type="button" aria-label="Xóa tìm kiếm" onClick={() => {
              onSearch('')
              inputRef.current.focus()
            }}><X size={16} /></button>
          )}
        </div>
      </div>
    </header>
  )
}

function VehicleTotals({ totals }) {
  const entries = [
    { title: 'Phương tiện tái phạm', value: totals.vehicles.toLocaleString('vi-VN'), icon: CarFront },
    { title: 'Tổng lượt vi phạm', value: totals.violations?.toLocaleString('vi-VN'), icon: FileStack },
    { title: 'Tiền phạt tích lũy', value: formatVnd(totals.fine), icon: Wallet },
  ]
  return (
    <dl className="tv-fleet-totals" aria-label="Tổng quan tất cả phương tiện tái phạm">
      {entries.map(({ title, value, icon: Icon }) => value != null && (
        <div key={title}>
          <dt><Icon size={17} aria-hidden="true" />{title}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function VehicleTable({ rows, start, maxCount, onSelect }) {
  return (
    <table className="tv-fleet-table" aria-label="Danh sách phương tiện tái phạm">
      <thead>
        <tr>
          <th scope="col">STT</th>
          <th scope="col">Biển số xe</th>
          <th scope="col">Loại xe</th>
          <th scope="col">Số lần vi phạm</th>
          <th scope="col">Tiền phạt tích lũy</th>
          <th scope="col">Gần nhất</th>
          <th scope="col"><span className="sr-only">Thao tác</span></th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => {
          const Icon = vehicleIcons[row.type] || CarFront
          const number = start + index + 1
          return (
            <tr
              key={number}
              data-selectable={Boolean(row.plate)}
              onClick={row.plate ? event => {
                event.currentTarget.querySelector('button').focus()
                onSelect(number - 1)
              } : undefined}
            >
              <td className="tv-fleet-index">{number}</td>
              <th scope="row">
                {row.plate
                  ? <strong className="tv-fleet-plate">{row.plate}</strong>
                  : <span className="tv-fleet-muted">Chưa rõ biển</span>}
              </th>
              <td className="tv-fleet-type">
                <span>{row.type && <Icon size={17} aria-hidden="true" />}{vehicleLabels[row.type] || 'Chưa rõ loại xe'}</span>
              </td>
              <td className="tv-fleet-count" data-label="Số lần vi phạm">
                <div>
                  <b>{row.count.toLocaleString('vi-VN')}</b>
                  <span aria-hidden="true"><i style={{ width: `${row.count / maxCount * 100}%` }} /></span>
                </div>
              </td>
              <td className="tv-fleet-fine" data-label="Tiền phạt tích lũy">
                {formatVnd(row.fine) ?? <span className="tv-fleet-muted">Chưa xác định</span>}
              </td>
              <td className="tv-fleet-time" data-label="Gần nhất">{row.last?.label ?? 'Chưa có thời gian'}</td>
              <td className="tv-fleet-view">
                {row.plate ? (
                  <button type="button" aria-label={`Xem chi tiết ${row.plate}`} data-row={number}>
                    Xem chi tiết <ArrowRight size={15} />
                  </button>
                ) : <span className="tv-fleet-muted">Thiếu biển số</span>}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function ListState({ error, retry, loading, searching, incomplete }) {
  if (loading) {
    return (
      <div className="tv-fleet-loading" role="status">
        Đang tải danh sách phương tiện…
        {[1, 2, 3].map(key => <div key={key} className="tv-loading-row" />)}
      </div>
    )
  }
  const messages = {
    unsupported: ['Đang chờ tích hợp Backend V2', 'Máy chủ chưa hỗ trợ danh sách phương tiện tái phạm.'],
    mock: ['Chế độ mô phỏng', 'Chưa có dữ liệu phương tiện tái phạm trong chế độ này.'],
    forbidden: ['Bạn không có quyền xem phương tiện', 'Tài khoản hiện tại chưa được phép truy cập dữ liệu này.'],
    failed: ['Không thể tải danh sách', 'Chưa lấy được đầy đủ dữ liệu phương tiện. Vui lòng thử lại.'],
    incomplete: ['Thiếu dữ liệu số lần vi phạm', 'Chưa thể xác định các xe có từ hai lần vi phạm.'],
    search: ['Không tìm thấy biển số phù hợp', 'Thử nhập một phần biển số hoặc xóa từ khóa để xem lại danh sách.'],
    empty: ['Chưa có phương tiện tái phạm', 'Danh sách sẽ hiển thị các xe có từ hai lần vi phạm.'],
  }
  const state = error || (searching ? 'search' : incomplete ? 'incomplete' : 'empty')
  const [title, message] = messages[state]
  const Icon = searching ? Search : CarFront
  return (
    <div className="tv-fleet-state" role={error === 'failed' ? 'alert' : 'status'}>
      <span><Icon size={27} aria-hidden="true" /></span>
      <h3>{title}</h3>
      <p>{message}</p>
      {['failed', 'unsupported'].includes(error) && (
        <button className="tv-evidence-button" type="button" onClick={retry}><RefreshCw size={14} /> Thử lại</button>
      )}
    </div>
  )
}

export default function VehiclesPage() {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [selection, setSelection] = useState(null)
  const selected = selection?.plate
  const [revision, setRevision] = useState(0)
  const [notice, setNotice] = useState('')
  const searchRef = useRef(null)
  const panelRef = useRef(null)
  const list = useVehicleData(revision)
  const history = useVehicleData(revision, selection)
  const query = plateKey(search)
  const filtered = useMemo(() => {
    const rows = list.data?.rows ?? []
    return query ? rows.filter(row => plateKey(row.plate).includes(query)) : rows
  }, [list.data, query])

  const pages = Math.ceil(filtered.length / pageSize)
  const current = Math.max(1, Math.min(page, pages))
  const start = (current - 1) * pageSize
  const index = !selection ? -1 : filtered[selection.position]?.plate === selected
    ? selection.position : filtered.findIndex(row => row.plate === selected)
  const previous = index > 0 ? filtered.findLastIndex((row, i) => i < index && row.plate) : -1
  const next = index >= 0 ? filtered.findIndex((row, i) => i > index && row.plate) : -1

  function select(position) {
    setNotice('')
    setPage(Math.floor(position / pageSize) + 1)
    setSelection({ plate: filtered[position].plate, position })
  }

  function closeDrawer() {
    setSelection(null)
    requestAnimationFrame(() => {
      const trigger = panelRef.current?.querySelector(`button[data-row="${index + 1}"]`)
      const target = trigger || (searchRef.current?.disabled ? panelRef.current : searchRef.current)
      target?.focus()
    })
  }

  function changePage(value) {
    setPage(value)
    panelRef.current?.scrollIntoView({ block: 'start' })
  }

  return (
    <div className="tv-fleet">
      <section className="tv-fleet-overview" aria-label="Tổng quan phương tiện">
        <VehicleSearch inputRef={searchRef} search={search} disabled={Boolean(list.error)}
          onSearch={value => { setSearch(value); setPage(1) }} />
        {list.data?.totals && <VehicleTotals totals={list.data.totals} />}
      </section>
      <section className="tv-fleet-panel" ref={panelRef} tabIndex={-1} aria-labelledby="fleet-list-title">
        <header>
          <h3 id="fleet-list-title"><History size={18} /> Hồ sơ phương tiện</h3>
          {list.data && <span role="status">{filtered.length.toLocaleString('vi-VN')} {query ? 'kết quả' : 'hồ sơ'}</span>}
        </header>
        {list.data?.incomplete && list.data.rows.length > 0 && (
          <p className="tv-fleet-warning">Đã bỏ qua các bản ghi thiếu số lần vi phạm hợp lệ.</p>
        )}
        {filtered.length ? (
          <VehicleTable rows={filtered.slice(start, start + pageSize)} start={start}
            maxCount={list.data.rows[0].count} onSelect={select} />
        ) : (
          <ListState error={list.error} loading={!list.error && !list.data} retry={list.retry}
            searching={Boolean(query && list.data?.rows.length)} incomplete={list.data?.incomplete} />
        )}
        {pages > 1 && (
          <nav className="tv-fleet-pages" aria-label="Phân trang phương tiện">
            <button type="button" disabled={current === 1} onClick={() => changePage(current - 1)}>
              <ChevronLeft size={16} /> Trước
            </button>
            <span>Trang {current} / {pages}</span>
            <button type="button" disabled={current === pages} onClick={() => changePage(current + 1)}>
              Sau <ChevronRight size={16} />
            </button>
          </nav>
        )}
      </section>
      {selected && (
        <VehicleHistoryDrawer
          plate={selected}
          vehicle={filtered[index]}
          resource={history}
          notice={notice}
          onClose={closeDrawer}
          onPrevious={previous >= 0 ? () => select(previous) : null}
          onNext={next >= 0 ? () => select(next) : null}
          onReviewed={status => {
            setNotice(status === 'VERIFIED' ? 'Đã duyệt biên bản.' : 'Đã từ chối biên bản.')
            setRevision(value => value + 1)
          }}
        />
      )}
    </div>
  )
}
