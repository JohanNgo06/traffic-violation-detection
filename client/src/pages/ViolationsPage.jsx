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

const violationLabels = {
  RED_LIGHT: 'Vượt đèn đỏ',
  WRONG_LANE: 'Đi sai làn',
  WRONG_WAY: 'Đi ngược chiều',
  SPEEDING: 'Chạy quá tốc độ',
}

const violationStyles = {
  RED_LIGHT: 'border-red-400/25 bg-red-400/[0.10] text-red-200',
  WRONG_LANE: 'border-orange-400/25 bg-orange-400/[0.10] text-orange-200',
  WRONG_WAY: 'border-purple-400/25 bg-purple-400/[0.10] text-purple-200',
  SPEEDING: 'border-yellow-400/25 bg-yellow-400/[0.10] text-yellow-200',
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

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError('')
      try {
        const data = await getViolations({
          sessionId: searchParams.get('sessionId') || '',
        })
        if (active) setItems(data)
      } catch (requestError) {
        if (active) setError(requestError.message || 'Không thể tải danh sách vi phạm.')
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => { active = false }
  }, [searchParams])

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
    <div className="space-y-5">
      <section className="rounded-2xl border border-white/[0.07] bg-gradient-to-br from-[#101d31] to-[#0b1422] p-5 sm:p-7">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-300">Phân tích sự kiện</p>
            <h2 className="mt-2 text-2xl font-semibold text-white">Lịch sử vi phạm</h2>
            {searchParams.get('sessionId') && (
              <p className="mt-2 text-xs text-slate-500">Phiên: {searchParams.get('sessionId')}</p>
            )}
          </div>
          {isMockMode && (
            <span className="w-fit rounded-full border border-amber-300/20 bg-amber-300/[0.08] px-3 py-1.5 text-xs text-amber-200">
              Dữ liệu mô phỏng
            </span>
          )}
        </div>
      </section>

      <section className="grid gap-3 rounded-2xl border border-white/[0.07] bg-[#0c1523] p-4 md:grid-cols-[minmax(180px,1fr)_180px_180px_auto] md:items-end">
        <label className="text-xs text-slate-400">
          Tìm kiếm
          <div className="relative mt-1.5">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={15} />
            <input
              className="h-10 w-full rounded-xl border border-slate-700/80 bg-[#08111e] pl-9 pr-3 text-sm text-white outline-none focus:border-blue-400/70"
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Track, session..."
              value={search}
            />
          </div>
        </label>
        <FilterSelect label="Loại phương tiện" value={vehicleType} onChange={setVehicleType} options={[
          ['motorbike', 'Xe máy'],
          ['car', 'Ô tô'],
          ['truck', 'Xe tải'],
          ['bus', 'Xe buýt'],
        ]} />
        <FilterSelect label="Loại vi phạm" value={violationType} onChange={setViolationType} options={[
          ['RED_LIGHT', 'Vượt đèn đỏ'],
          ['WRONG_LANE', 'Đi sai làn'],
          ['WRONG_WAY', 'Đi ngược chiều'],
          ['SPEEDING', 'Chạy quá tốc độ'],
        ]} />
        <button
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/[0.08] px-3 text-xs text-slate-400 transition hover:text-slate-200"
          onClick={clearFilters}
          type="button"
        >
          <RotateCcw size={14} />
          Xóa bộ lọc
        </button>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-400/20 bg-rose-400/[0.07] px-4 py-3 text-sm text-rose-200" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-64 animate-pulse rounded-2xl border border-white/[0.06] bg-white/[0.025]" />
      ) : filtered.length === 0 ? (
        <EmptyState />
      ) : (
        <section className="overflow-hidden rounded-2xl border border-white/[0.07] bg-[#0c1523]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left">
              <thead className="border-b border-white/[0.07] text-[11px] uppercase tracking-[0.12em] text-slate-500">
                <tr>
                  {['STT', 'Track ID', 'Loại phương tiện', 'Loại vi phạm', 'Thời điểm', 'Session ID', 'Thao tác'].map((column) => (
                    <th className="px-4 py-3 font-medium" key={column}>{column}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {filtered.map((item, index) => (
                  <tr className="text-sm text-slate-300 transition hover:bg-white/[0.025]" key={`${item.trackId}-${item.sessionId}-${index}`}>
                    <td className="px-4 py-3 text-slate-500">{index + 1}</td>
                    <td className="px-4 py-3 font-medium text-slate-200">{item.trackId || 'Không rõ'}</td>
                    <td className="px-4 py-3">{vehicleLabels[item.vehicleType] || item.vehicleType || 'Khác'}</td>
                    <td className="px-4 py-3"><ViolationBadge type={item.violationType} /></td>
                    <td className="px-4 py-3">{Number.isFinite(Number(item.timestampInVideo)) ? `${Number(item.timestampInVideo).toFixed(1)} giây` : 'Không rõ'}</td>
                    <td className="max-w-40 truncate px-4 py-3 text-xs text-slate-500" title={item.sessionId}>{item.sessionId}</td>
                    <td className="px-4 py-3">
                      <button
                        className="inline-flex items-center gap-2 rounded-lg border border-white/[0.08] px-3 py-2 text-xs text-slate-300 transition hover:border-blue-400/20 hover:text-blue-200"
                        onClick={() => setSelected(item)}
                        type="button"
                      >
                        <Eye size={14} />
                        Xem bằng chứng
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
    <label className="text-xs text-slate-400">
      {label}
      <select
        className="mt-1.5 h-10 w-full rounded-xl border border-slate-700/80 bg-[#08111e] px-3 text-sm text-slate-300 outline-none focus:border-blue-400/70"
        onChange={(event) => onChange(event.target.value)}
        value={value}
      >
        <option value="">Tất cả</option>
        {options.map(([optionValue, labelText]) => (
          <option key={optionValue} value={optionValue}>{labelText}</option>
        ))}
      </select>
    </label>
  )
}

function ViolationBadge({ type }) {
  const label = violationLabels[type] || 'Vi phạm khác'
  return (
    <span className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-medium ${violationStyles[type] || 'border-slate-400/20 bg-slate-400/[0.08] text-slate-300'}`}>
      {label}
    </span>
  )
}

function EvidenceModal({ item, onClose }) {
  const fullUrl = getEvidenceUrl(item.fullImageUrl)
  const cropUrl = getEvidenceUrl(item.cropImageUrl)
  const [fullError, setFullError] = useState(false)
  const [cropError, setCropError] = useState(false)

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-3 sm:p-6" role="dialog" aria-modal="true">
      <div className="max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-2xl border border-white/[0.08] bg-[#0d1726] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-4">
          <div>
            <h3 className="text-base font-semibold text-white">Bằng chứng vi phạm</h3>
            <p className="mt-1 text-xs text-slate-500">Track {item.trackId || 'Không rõ'}</p>
          </div>
          <button aria-label="Đóng" className="rounded-lg p-2 text-slate-400 hover:bg-white/[0.05]" onClick={onClose} type="button">
            <X size={18} />
          </button>
        </div>
        <div className="grid gap-4 p-4 md:grid-cols-2">
          <EvidenceImage label="Ảnh toàn cảnh" src={fullError ? '/mock/evidence-placeholder.svg' : fullUrl} onError={() => setFullError(true)} />
          <EvidenceImage label="Ảnh cắt phương tiện" src={cropError ? '/mock/evidence-placeholder.svg' : cropUrl} onError={() => setCropError(true)} />
        </div>
        <div className="grid gap-3 border-t border-white/[0.07] p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Info label="Loại vi phạm"><ViolationBadge type={item.violationType} /></Info>
          <Info label="Phương tiện" value={vehicleLabels[item.vehicleType] || item.vehicleType || 'Không rõ'} />
          <Info label="Thời điểm" value={Number.isFinite(Number(item.timestampInVideo)) ? `${Number(item.timestampInVideo).toFixed(1)} giây` : 'Không rõ'} />
          <Info label="Session" value={item.sessionId || 'Không rõ'} />
        </div>
      </div>
    </div>
  )
}

function EvidenceImage({ label, src, onError }) {
  return (
    <figure>
      <figcaption className="mb-2 text-xs font-medium text-slate-400">{label}</figcaption>
      <button
        className="block h-56 w-full overflow-hidden rounded-xl border border-white/[0.07] bg-black"
        onClick={() => window.open(src, '_blank', 'noopener,noreferrer')}
        title="Mở ảnh lớn"
        type="button"
      >
        <img
          alt={label}
          className="h-full w-full object-contain"
          onError={onError}
          src={src}
        />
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
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.025] p-3">
      <p className="text-[11px] text-slate-500">{label}</p>
      <div className="mt-2 text-xs text-slate-300">{children || value}</div>
    </div>
  )
}

function EmptyState() {
  return (
    <div className="flex h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-700/70 bg-white/[0.015] text-center">
      <ImageOff className="text-slate-600" size={28} />
      <p className="mt-3 text-sm font-medium text-slate-300">Không có vi phạm</p>
      <p className="mt-1 text-xs text-slate-500">Thử thay đổi bộ lọc hoặc tìm kiếm.</p>
    </div>
  )
}

export default ViolationsPage
