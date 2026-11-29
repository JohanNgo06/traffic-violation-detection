import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  AlertTriangle,
  Ban,
  Gauge,
  History,
  Radio,
  RefreshCw,
  Square,
  TrafficCone,
  Unplug,
  VideoOff,
  Waypoints,
} from 'lucide-react'
import { getStoredUser } from '../utils/authStorage.js'
import {
  connectMonitorSocket,
  isMonitorMockMode,
  stopMonitorSession,
} from '../services/monitorService.js'

const VIOLATION_META = {
  RED_LIGHT: {
    label: 'Vượt đèn đỏ',
    badge: 'border-red-400/25 bg-red-400/[0.12] text-red-200',
    icon: TrafficCone,
  },
  WRONG_LANE: {
    label: 'Đi sai làn',
    badge: 'border-orange-400/25 bg-orange-400/[0.12] text-orange-200',
    icon: Waypoints,
  },
  WRONG_WAY: {
    label: 'Đi ngược chiều',
    badge: 'border-purple-400/25 bg-purple-400/[0.12] text-purple-200',
    icon: RefreshCw,
  },
  SPEEDING: {
    label: 'Chạy quá tốc độ',
    badge: 'border-yellow-400/25 bg-yellow-400/[0.12] text-yellow-200',
    icon: Gauge,
  },
}

const VEHICLE_LABELS = {
  motorbike: 'Xe máy',
  car: 'Ô tô',
  truck: 'Xe tải',
  bus: 'Xe buýt',
}

function getViolationKey(item) {
  return [
    item.sessionId,
    item.trackId,
    item.violationType,
    item.timestampInVideo,
  ].join('-')
}

function createMockViolation(sessionId, index) {
  const types = ['RED_LIGHT', 'WRONG_LANE', 'WRONG_WAY', 'SPEEDING']
  const vehicles = ['motorbike', 'car', 'truck', 'bus']
  const type = types[index % types.length]
  const vehicleType = vehicles[index % vehicles.length]
  const item = {
    sessionId,
    trackId: `TRACK_${String(index + 1).padStart(3, '0')}`,
    vehicleType,
    violationType: type,
    timestampInVideo: Number((10.5 + index * 2.75).toFixed(2)),
    fullImageUrl: '',
    cropImageUrl: '',
  }

  if (type === 'SPEEDING') {
    item.recordedSpeed = 55 + (index % 4) * 5
    item.speedLimit = 40
  }

  return item
}

function MonitorPage() {
  const { sessionId } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const streamUrlFromUpload = location.state?.streamUrl
  const streamUrl = isMonitorMockMode
    ? ''
    : (streamUrlFromUpload || `http://localhost:8000/stream/${sessionId}`)

  const [streamStatus, setStreamStatus] = useState(
    isMonitorMockMode ? 'analyzing' : 'connecting',
  )
  const [socketStatus, setSocketStatus] = useState(
    isMonitorMockMode ? 'mock' : 'connecting',
  )
  const [sessionStatus, setSessionStatus] = useState('analyzing')
  const [violations, setViolations] = useState([])
  const [isStopping, setIsStopping] = useState(false)
  const [notice, setNotice] = useState(null)
  const knownViolationKeys = useRef(new Set())
  const mockIndex = useRef(0)

  const addViolation = useCallback((payload) => {
    if (!payload || payload.sessionId !== sessionId) return
    const key = getViolationKey(payload)
    if (knownViolationKeys.current.has(key)) return
    knownViolationKeys.current.add(key)

    setViolations((current) => [
      payload,
      ...current.filter((item) => getViolationKey(item) !== key),
    ].slice(0, 50))
  }, [sessionId])

  useEffect(() => {
    if (isMonitorMockMode) {
      if (sessionStatus === 'stopped') return undefined

      const interval = window.setInterval(() => {
        mockIndex.current += 1
        addViolation(createMockViolation(sessionId, mockIndex.current))
      }, 4000)

      return () => window.clearInterval(interval)
    }

    const user = getStoredUser()
    const socket = connectMonitorSocket({
      userId: user?.id,
      sessionId,
      onViolation: addViolation,
      onStatus: setSocketStatus,
    })

    return () => socket?.disconnect()
  }, [addViolation, sessionId, sessionStatus])

  useEffect(() => {
    knownViolationKeys.current.clear()
  }, [sessionId])

  async function handleStop() {
    setNotice(null)
    setIsStopping(true)
    try {
      await stopMonitorSession(sessionId)
      setSessionStatus('stopped')
      setStreamStatus('stopped')
      setNotice({ type: 'success', text: 'Đã dừng xử lý phiên giám sát.' })
    } catch (error) {
      setNotice({
        type: 'error',
        text: error.message || 'Không thể dừng xử lý. Vui lòng thử lại.',
      })
    } finally {
      setIsStopping(false)
    }
  }

  function handleStreamError() {
    setStreamStatus('error')
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,7fr)_minmax(320px,3fr)]">
      <section className="min-w-0 space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-300">Giám sát realtime</p>
            <h2 className="mt-1 text-xl font-semibold text-white">Phiên #{sessionId}</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            {isMonitorMockMode && (
              <span className="inline-flex items-center gap-2 rounded-full border border-amber-300/20 bg-amber-300/[0.08] px-3 py-1.5 text-xs font-medium text-amber-200">
                <Ban size={13} /> MOCK LIVE
              </span>
            )}
            <StreamBadge status={streamStatus} />
          </div>
        </div>

        {notice && (
          <div
            className={`rounded-xl border px-4 py-3 text-sm ${notice.type === 'success' ? 'border-emerald-400/20 bg-emerald-400/[0.07] text-emerald-200' : 'border-rose-400/20 bg-rose-400/[0.07] text-rose-200'}`}
            role={notice.type === 'success' ? 'status' : 'alert'}
          >
            {notice.text}
          </div>
        )}

        <div className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#050913]">
          {isMonitorMockMode ? (
            <MockCamera streamStatus={streamStatus} />
          ) : streamStatus === 'error' || streamStatus === 'stopped' ? (
            <StreamFallback status={streamStatus} />
          ) : (
            <>
              {streamStatus === 'connecting' && (
                <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#050913]/75">
                  <div className="text-center">
                    <RefreshCw className="mx-auto animate-spin text-blue-300" size={22} />
                    <p className="mt-3 text-xs text-slate-400">Đang kết nối luồng AI...</p>
                  </div>
                </div>
              )}
              <img
                alt="AI Stream"
                className="aspect-video w-full object-contain"
                onError={handleStreamError}
                onLoad={() => setStreamStatus('analyzing')}
                src={streamUrl}
              />
            </>
          )}
        </div>

        <div className="flex flex-col gap-3 rounded-2xl border border-white/[0.07] bg-[#0c1523] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className={`h-2.5 w-2.5 rounded-full ${sessionStatus === 'stopped' ? 'bg-slate-500' : 'bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.5)]'}`} />
            <div>
              <p className="text-sm font-medium text-slate-200">
                {sessionStatus === 'stopped' ? 'Phiên đã dừng' : 'Phiên đang phân tích'}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                {isMonitorMockMode ? 'Dữ liệu mô phỏng, không phải AI thật.' : 'Trạng thái được liên kết với Backend.'}
              </p>
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/[0.08] px-4 py-2.5 text-sm font-medium text-slate-300 transition hover:border-blue-400/20 hover:bg-blue-400/[0.06]"
              onClick={() => navigate(`/violations?sessionId=${encodeURIComponent(sessionId)}`)}
              type="button"
            >
              <History size={16} />
              Xem báo cáo vi phạm
            </button>
            <button
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-400/20 bg-rose-400/[0.08] px-4 py-2.5 text-sm font-medium text-rose-200 transition hover:bg-rose-400/[0.14] disabled:cursor-not-allowed disabled:opacity-60"
              disabled={isStopping || sessionStatus === 'stopped'}
              onClick={handleStop}
              type="button"
            >
              {isStopping ? <RefreshCw className="animate-spin" size={16} /> : <Square size={15} />}
              {isStopping ? 'Đang dừng...' : 'Dừng xử lý'}
            </button>
          </div>
        </div>
      </section>

      <aside className="min-h-[480px] overflow-hidden rounded-2xl border border-white/[0.07] bg-[#0c1523] xl:max-h-[calc(100vh-130px)]">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-4">
          <div>
            <p className="text-sm font-semibold text-white">Cảnh báo trực tiếp</p>
            <p className="mt-1 text-[11px] text-slate-500">
              {isMonitorMockMode ? 'Giả lập realtime • dữ liệu mock' : 'Socket.IO realtime'}
            </p>
          </div>
          <span className="flex h-7 min-w-7 items-center justify-center rounded-full border border-blue-400/20 bg-blue-400/[0.08] px-2 text-xs font-semibold text-blue-200">
            {violations.length}
          </span>
        </div>

        {socketStatus === 'disconnected' && (
          <div className="mx-4 mt-3 flex items-center gap-2 rounded-lg border border-amber-400/20 bg-amber-400/[0.07] px-3 py-2 text-xs text-amber-200">
            <Unplug size={14} />
            Mất kết nối Socket.IO. Dữ liệu cũ vẫn được giữ.
          </div>
        )}

        {violations.length === 0 ? (
          <div className="flex h-[360px] flex-col items-center justify-center px-6 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full border border-slate-700/70 bg-white/[0.025] text-slate-500">
              <Radio size={20} />
            </span>
            <p className="mt-4 text-sm font-medium text-slate-300">Chưa có cảnh báo</p>
            <p className="mt-2 max-w-56 text-xs leading-5 text-slate-500">
              {isMonitorMockMode
                ? 'Cảnh báo mock sẽ xuất hiện sau vài giây.'
                : 'Hệ thống đang chờ sự kiện new_violation.'}
            </p>
          </div>
        ) : (
          <div className="max-h-[calc(100vh-220px)] space-y-3 overflow-y-auto p-4">
            {violations.map((item) => (
              <ViolationCard item={item} key={getViolationKey(item)} />
            ))}
          </div>
        )}
      </aside>
    </div>
  )
}

function StreamBadge({ status }) {
  const labels = {
    connecting: ['Đang kết nối', 'bg-sky-400'],
    analyzing: ['Đang phân tích', 'bg-emerald-400'],
    stopped: ['Đã dừng', 'bg-slate-500'],
    error: ['Mất kết nối', 'bg-rose-400'],
  }
  const [label, color] = labels[status] || labels.error

  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.035] px-3 py-1.5 text-xs font-medium text-slate-300">
      <span className={`h-2 w-2 rounded-full ${color}`} />
      {label}
    </span>
  )
}

function MockCamera({ streamStatus }) {
  return (
    <div className="relative aspect-video overflow-hidden bg-[#08101d]">
      <div className="absolute inset-0 bg-[linear-gradient(rgba(96,165,250,0.06)_1px,transparent_1px),linear-gradient(90deg,rgba(96,165,250,0.06)_1px,transparent_1px)] bg-[size:32px_32px]" />
      <div className="absolute inset-x-0 top-0 flex items-center justify-between p-4">
        <span className="rounded-md bg-black/55 px-2.5 py-1 text-[10px] font-semibold tracking-[0.12em] text-red-300">
          ● LIVE MOCK
        </span>
        <span className="rounded-md bg-black/55 px-2.5 py-1 text-[10px] text-slate-300">CAM_01 — 1280×720</span>
      </div>
      <div className="absolute bottom-0 left-0 right-0 h-[34%] border-t border-emerald-400/50 bg-[linear-gradient(145deg,transparent_48%,rgba(34,197,94,0.12)_49%,rgba(34,197,94,0.12)_51%,transparent_52%)]" />
      <div className="absolute left-[30%] top-[56%] h-1.5 w-[40%] rotate-[-2deg] bg-red-400/90 shadow-[0_0_12px_rgba(248,113,113,0.5)]" />
      <div className="absolute bottom-[9%] left-[18%] h-12 w-20 rounded-lg border-2 border-blue-400/70 bg-blue-400/10">
        <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-[9px] text-blue-200">TRACK_001</span>
      </div>
      <div className="absolute bottom-[18%] right-[22%] h-9 w-14 rounded-lg border-2 border-yellow-400/70 bg-yellow-400/10" />
      {streamStatus === 'stopped' && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/75">
          <div className="text-center text-slate-300">
            <Square className="mx-auto" size={24} />
            <p className="mt-2 text-sm">Luồng mock đã dừng</p>
          </div>
        </div>
      )}
    </div>
  )
}

function StreamFallback({ status }) {
  return (
    <div className="flex aspect-video flex-col items-center justify-center text-slate-400">
      <VideoOff size={32} />
      <p className="mt-3 text-sm font-medium">
        {status === 'stopped' ? 'Phiên phân tích đã dừng' : 'Không thể tải luồng video'}
      </p>
      <p className="mt-1 text-xs text-slate-600">Vui lòng kiểm tra AI Worker hoặc Backend.</p>
    </div>
  )
}

function ViolationCard({ item }) {
  const meta = VIOLATION_META[item.violationType] || {
    label: 'Vi phạm khác',
    badge: 'border-slate-400/20 bg-slate-400/[0.08] text-slate-300',
    icon: AlertTriangle,
  }
  const Icon = meta.icon
  const cropUrl = item.cropImageUrl
    ? (item.cropImageUrl.startsWith('http')
      ? item.cropImageUrl
      : `http://localhost:5000${item.cropImageUrl.startsWith('/') ? '' : '/'}${item.cropImageUrl}`)
    : '/mock/evidence-placeholder.svg'

  return (
    <article className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#09111d]">
      <div className="flex gap-3 p-3">
        <img
          alt={`Ảnh bằng chứng ${meta.label}`}
          className="h-20 w-28 shrink-0 rounded-lg border border-white/[0.06] object-cover"
          onError={(event) => {
            event.currentTarget.src = '/mock/evidence-placeholder.svg'
          }}
          src={cropUrl}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-[10px] font-semibold ${meta.badge}`}>
              <Icon size={11} />
              {meta.label}
            </span>
          </div>
          <p className="mt-2 text-xs font-medium text-slate-300">
            {VEHICLE_LABELS[item.vehicleType] || item.vehicleType || 'Phương tiện khác'}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Track: {item.trackId || 'Không rõ'}</p>
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-white/[0.06] px-3 py-2.5 text-[11px] text-slate-500">
        <span>{Number.isFinite(Number(item.timestampInVideo)) ? `${Number(item.timestampInVideo).toFixed(1)} giây` : 'Không rõ thời điểm'}</span>
        {item.violationType === 'SPEEDING' && item.recordedSpeed != null && item.speedLimit != null && (
          <span className="font-medium text-yellow-200">{item.recordedSpeed} / {item.speedLimit} km/h</span>
        )}
      </div>
    </article>
  )
}

export default MonitorPage
