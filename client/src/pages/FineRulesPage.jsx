import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeftRight, CarFront, CheckCircle2, CircleStop, Gauge, LockKeyhole, Pencil,
  RefreshCw, RotateCcw, Scale, Split, TableProperties,
} from 'lucide-react'
import { getFineRules } from '../api/fineRuleApi.js'
import FineRuleEditor from '../components/FineRuleEditor.jsx'
import { isMockMode } from '../services/dashboardService.js'
import { loadFineRules, ruleMatrix, typeName } from '../services/fineRuleData.js'
import { formatVnd, vehicleLabels, violationLabels, violationTones } from '../utils/violation.js'
import './fineRules.css'

const markers = new Map([
  ['RED_LIGHT', [CircleStop, violationTones.RED_LIGHT]],
  ['WRONG_LANE', [Split, violationTones.WRONG_LANE]],
  ['WRONG_WAY', [ArrowLeftRight, violationTones.WRONG_WAY]],
  ['SPEEDING', [Gauge, violationTones.SPEEDING]],
])

function Overview({ totals }) {
  return (
    <header className="tv-rules-heading">
      <span className="tv-rules-seal"><Scale size={32} strokeWidth={1.55} aria-hidden="true" /></span>
      <div>
        <h2>Cấu hình bảng giá phạt</h2>
        <p>Đối chiếu khung tiền phạt và căn cứ pháp lý cho từng loại xe.</p>
      </div>
      {totals && (
        <dl>
          {['Quy tắc', 'Loại vi phạm', 'Loại xe'].map((label, i) => (
            <div key={label}><dt>{label}</dt><dd>{totals[i].toLocaleString('vi-VN')}</dd></div>
          ))}
        </dl>
      )}
    </header>
  )
}

function Filters({ matrix, violation, vehicle, setViolation, setVehicle, reset }) {
  return (
    <div className="tv-rules-filters">
      <div role="group" aria-label="Loại vi phạm">
        {[{ value: '', label: 'Tất cả' }, ...matrix.violations].map(({ value, label }) => {
          const [Icon, tone] = markers.get(value) ?? [TableProperties]
          return (
            <button key={value} type="button" data-tone={tone} aria-pressed={violation === value}
              onClick={() => setViolation(value)}>
              <Icon size={16} aria-hidden="true" />{label}
            </button>
          )
        })}
      </div>
      <label>
        <CarFront size={17} aria-hidden="true" />
        <select aria-label="Loại phương tiện" value={vehicle} onChange={event => setVehicle(event.target.value)}>
          <option value="">Tất cả loại xe</option>
          {matrix.vehicles.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <button type="button" className="tv-rules-reset" onClick={reset} disabled={!violation && !vehicle}>
        <RotateCcw size={14} aria-hidden="true" />Xóa lọc
      </button>
    </div>
  )
}

function Clause({ value }) {
  if (!value.trim()) return <span className="tv-rules-muted">Chưa có căn cứ</span>
  if (value.length < 80 && !value.includes('\n')) return value
  return (
    <details className="tv-rules-clause">
      <summary>Xem căn cứ đầy đủ</summary>
      <p>{value}</p>
    </details>
  )
}

function DefaultAmount({ rule }) {
  const { minFine, maxFine, defaultFine, invalid } = rule
  return (
    <td className="tv-rule-money tv-rule-default">
      {formatVnd(defaultFine) ?? 'Chưa xác định'}
      {invalid ? <small>Kiểm tra mức phạt</small> : minFine !== maxFine && (
        <span className="tv-rule-scale" title="Vị trí mức mặc định trong khoảng tối thiểu đến tối đa">
          <i style={{ left: `${100 * (defaultFine - minFine) / (maxFine - minFine)}%` }} />
        </span>
      )}
    </td>
  )
}

function Matrix({ groups, onEdit }) {
  return (
    <div className="tv-rules-scroll" tabIndex={0} role="region" aria-label="Bảng mức phạt, có thể cuộn ngang">
      <table className="tv-rules-table">
        <caption className="sr-only">Mức phạt theo loại vi phạm và loại phương tiện</caption>
        <thead>
          <tr>
            <th scope="col">STT</th>
            <th scope="col">Loại vi phạm</th>
            <th scope="col">Loại xe</th>
            <th scope="col" className="tv-rule-money">Tối thiểu</th>
            <th scope="col" className="tv-rule-money">Tối đa</th>
            <th scope="col" className="tv-rule-money tv-rule-default">Mặc định</th>
            <th scope="col">Căn cứ pháp lý</th>
            <th scope="col"><span className="sr-only">Thao tác</span></th>
          </tr>
        </thead>
        {groups.map(({ code, rows, offset }) => {
          const [Icon, tone] = markers.get(code) ?? [Scale]
          const name = typeName(violationLabels, code)
          return (
            <tbody key={code} data-tone={tone}>
              {rows.map((rule, index) => {
                const vehicle = typeName(vehicleLabels, rule.vehicleType)
                return (
                  <tr key={rule.id && !rule.blocked ? rule.id : `blocked-${index}`}>
                    <td>{offset + index + 1}</td>
                    {index === 0 && (
                      <th scope="rowgroup" rowSpan={rows.length}>
                        <span><Icon size={18} aria-hidden="true" />{name}</span>
                      </th>
                    )}
                    <th scope="row">{vehicle}</th>
                    <td className="tv-rule-money">{formatVnd(rule.minFine) ?? 'Chưa xác định'}</td>
                    <td className="tv-rule-money">{formatVnd(rule.maxFine) ?? 'Chưa xác định'}</td>
                    <DefaultAmount rule={rule} />
                    <td className="tv-rule-law">{rule.blocked && <small>{rule.blocked}</small>}<Clause value={rule.decreeClause} /></td>
                    <td>
                      <button type="button" className="tv-rule-edit" disabled={Boolean(rule.blocked)}
                        title={rule.blocked} aria-label={`Sửa ${name}, ${vehicle}`} onClick={() => onEdit(rule)}>
                        {rule.blocked ? <LockKeyhole size={14} /> : <Pencil size={14} />}Sửa
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          )
        })}
      </table>
    </div>
  )
}

function State({ mode, retry }) {
  const messages = {
    loading: ['Đang tải bảng giá phạt…'],
    mock: ['Chế độ mô phỏng', 'Chưa có bảng giá phạt trong chế độ này.'],
    unsupported: ['Đang chờ tích hợp Backend V2', 'Máy chủ chưa hỗ trợ tải bảng giá phạt.'],
    forbidden: ['Không có quyền truy cập', 'Tài khoản hiện tại chưa được phép xem bảng giá phạt.'],
    failed: ['Không tải được bảng giá phạt', 'Chưa nhận được danh sách quy tắc đầy đủ. Vui lòng thử lại.'],
    empty: ['Chưa có quy tắc xử phạt', 'Các mức phạt sẽ xuất hiện khi máy chủ cung cấp quy tắc.'],
    filtered: ['Không có quy tắc phù hợp', 'Thử đổi loại vi phạm hoặc loại xe.'],
  }
  const [title, message] = messages[mode]
  return (
    <div className="tv-rules-state" role={mode === 'failed' ? 'alert' : 'status'}>
      <TableProperties size={28} aria-hidden="true" />
      <h3>{title}</h3>
      {message && <p>{message}</p>}
      {['failed', 'unsupported'].includes(mode) && (
        <button className="tv-button tv-button-secondary" type="button" onClick={retry}>
          <RefreshCw size={15} />Thử lại
        </button>
      )}
    </div>
  )
}

export default function FineRulesPage() {
  const [list, setList] = useState(null)
  const [state, setState] = useState(isMockMode ? 'mock' : 'loading')
  const [violation, setViolation] = useState('')
  const [vehicle, setVehicle] = useState('')
  const [editing, setEditing] = useState(null)
  const [notice, setNotice] = useState('')
  const panel = useRef(null)
  const matrix = ruleMatrix(list?.rules ?? [], violation, vehicle)

  useEffect(() => {
    if (state !== 'loading') return
    const controller = new AbortController()
    const { signal } = controller
    loadFineRules(getFineRules, signal).then(data => {
      if (signal.aborted) return
      setList(data)
      setState(data.rules.length ? 'ready' : 'empty')
    }).catch(error => {
      if (signal.aborted) return
      const status = error.response?.status
      if (status === 403) setState('forbidden')
      else if ([404, 405, 501].includes(status)) setState('unsupported')
      else setState('failed')
    })
    return () => controller.abort()
  }, [state])

  function closeEditor(forbidden = false) {
    if (forbidden) {
      setList(current => ({
        ...current,
        rules: current.rules.map(row => row.id === editing.id ? { ...row, blocked: 'Chỉ đọc' } : row),
      }))
    }
    setEditing(null)
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) panel.current?.focus()
    })
  }

  return (
    <div className="tv-rules">
      <Overview totals={matrix.totals} />
      <section ref={panel} className="tv-rules-panel" tabIndex={-1} aria-label="Quy tắc xử phạt">
        {state === 'ready' && (
          <Filters matrix={matrix} violation={violation} vehicle={vehicle}
            setViolation={setViolation} setVehicle={setVehicle}
            reset={() => { setViolation(''); setVehicle('') }} />
        )}
        {list?.readOnly && <p className="tv-rules-notice"><LockKeyhole size={15} />Bạn chỉ có quyền xem bảng giá phạt.</p>}
        {notice && <p className="tv-rules-notice" role="status"><CheckCircle2 size={16} />{notice}</p>}
        {matrix.groups.length ? (
          <>
            <p className="tv-rules-hint"><ArrowLeftRight size={14} />Cuộn ngang để xem các mức phạt</p>
            <Matrix groups={matrix.groups} onEdit={rule => { setNotice(''); setEditing(rule) }} />
          </>
        ) : (
          <State mode={state === 'ready' ? 'filtered' : state} retry={() => setState('loading')} />
        )}
      </section>
      {editing && (
        <FineRuleEditor rule={editing} list={list} onClose={closeEditor} onSaved={data => {
          setList(data)
          setNotice(`Đã lưu quy tắc ${typeName(violationLabels, editing.violationType)} cho ${typeName(vehicleLabels, editing.vehicleType)}.`)
          closeEditor()
        }} />
      )}
    </div>
  )
}
