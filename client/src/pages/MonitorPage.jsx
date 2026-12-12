import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  AlertTriangle,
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
import { getSessionStatusLabel, normalizeSessionStatus } from '../utils/sessionStatus.js'
import { getSessions } from '../services/dashboardService.js'
import {
  connectMonitorSocket,
  isMonitorMockMode,
  stopMonitorSession,
} from '../services/monitorService.js'

const VIOLATION_META = {
  RED_LIGHT: {
    label: 'Vượt đèn đỏ',
    badge: 'border-red-400/25 bg-red-400/[0.12] text-red-200',
    tone: 'red',
    icon: TrafficCone,
  },
  WRONG_LANE: {
    label: 'Đi sai làn',
    badge: 'border-orange-400/25 bg-orange-400/[0.12] text-orange-200',
    tone: 'orange',
    icon: Waypoints,
  },
  WRONG_WAY: {
    label: 'Đi ngược chiều',
    badge: 'border-purple-400/25 bg-purple-400/[0.12] text-purple-200',
    tone: 'purple',
    icon: RefreshCw,
  },
  SPEEDING: {
    label: 'Chạy quá tốc độ',
    badge: 'border-yellow-400/25 bg-yellow-400/[0.12] text-yellow-200',
    tone: 'yellow',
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
  const sessionStatusFromNavigation = location.state?.sessionStatus
  const streamUrl = isMonitorMockMode
    ? ''
    : (streamUrlFromUpload || `http://localhost:8000/stream/${sessionId}`)

  const [streamStatus, setStreamStatus] = useState(
    isMonitorMockMode ? 'analyzing' : 'connecting',
  )
  const [socketStatus, setSocketStatus] = useState(
    isMonitorMockMode ? 'mock' : 'connecting',
  )
  const [sessionStatusState, setSessionStatusState] = useState(null)
  const [violations, setViolations] = useState([])
  const [newestViolationKey, setNewestViolationKey] = useState(null)
  const [isStopping, setIsStopping] = useState(false)
  const [notice, setNotice] = useState(null)
  const knownViolationKeys = useRef(new Set())
  const mockIndex = useRef(0)
  const sessionStatusLookupRef = useRef(0)
  const sessionStatus = sessionStatusState?.locationKey === location.key
    ? sessionStatusState.status
    : normalizeSessionStatus(sessionStatusFromNavigation)

  const addViolation = useCallback((payload) => {
    if (!payload || payload.sessionId !== sessionId) return
    const key = getViolationKey(payload)
    if (knownViolationKeys.current.has(key)) return
    knownViolationKeys.current.add(key)
    setNewestViolationKey(key)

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

  useEffect(() => {
    let active = true
    const lookupId = ++sessionStatusLookupRef.current

    if (sessionStatusFromNavigation) {
      return () => {
        active = false
        if (sessionStatusLookupRef.current === lookupId) {
          sessionStatusLookupRef.current += 1
        }
      }
    }

    getSessions()
      .then((sessions) => {
        if (!active || sessionStatusLookupRef.current !== lookupId) return
        const session = sessions.find((item) => String(item._id) === String(sessionId))
        setSessionStatusState({
          locationKey: location.key,
          status: normalizeSessionStatus(session?.status || session?.processingStatus),
        })
      })
      .catch((error) => {
        if (!active || sessionStatusLookupRef.current !== lookupId) return
        console.error('Không thể tải trạng thái phiên giám sát:', error)
        setSessionStatusState({ locationKey: location.key, status: 'unknown' })
      })

    return () => {
      active = false
      if (sessionStatusLookupRef.current === lookupId) {
        sessionStatusLookupRef.current += 1
      }
    }
  }, [sessionId, sessionStatusFromNavigation, location.key])

  async function handleStop() {
    setNotice(null)
    setIsStopping(true)
    try {
      const result = await stopMonitorSession(sessionId)
      sessionStatusLookupRef.current += 1
      setSessionStatusState({
        locationKey: location.key,
        status: normalizeSessionStatus(isMonitorMockMode ? 'stopped' : result?.session?.status),
      })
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

  const normalizedSessionStatus = normalizeSessionStatus(sessionStatus)
  const sessionTone = {
    pending: 'pending',
    processing: 'active',
    completed: 'ready',
    stopped: 'stopped',
  }[normalizedSessionStatus] || 'unknown'
  const videoTone = streamStatus === 'analyzing'
    ? (isMonitorMockMode ? 'mock' : 'ready')
    : streamStatus
  const socketTone = isMonitorMockMode
    ? 'mock'
    : socketStatus === 'connected'
      ? 'ready'
      : socketStatus === 'disconnected'
        ? 'error'
        : 'pending'

  return (
    <div className="tv-monitor-page">
      <header className="tv-monitor-overview">
        <div className="tv-monitor-overview__copy">
          <p className="tv-monitor-overview__kicker">Traffic Vision · phân tích thị giác máy tính</p>
          <h2>Trạm giám sát AI</h2>
          <p>Theo dõi luồng hình ảnh và sự kiện được ghi nhận trong phiên này.</p>
        </div>
        <div className="tv-monitor-overview__context">
          <div
            aria-label="Trạng thái phiên, video và Socket.IO"
            className="tv-monitor-statuses"
            role="group"
          >
            <StatusPill
              label="Phiên"
              tone={sessionTone}
              value={getSessionStatusLabel(normalizedSessionStatus)}
            />
            <StatusPill
              label="Video"
              tone={videoTone}
              value={isMonitorMockMode
                ? (streamStatus === 'stopped' ? 'Đã dừng' : 'Mô phỏng')
                : ({
                  connecting: 'Đang kết nối',
                  analyzing: 'Đang nhận hình',
                  stopped: 'Đã dừng',
                  error: 'Mất kết nối',
                }[streamStatus] || 'Không xác định')}
            />
            <StatusPill
              label="Socket.IO"
              tone={socketTone}
              value={isMonitorMockMode
                ? 'Không dùng'
                : ({
                  connecting: 'Đang kết nối',
                  connected: 'Đã kết nối',
                  disconnected: 'Mất kết nối',
                }[socketStatus] || 'Không xác định')}
            />
          </div>
        </div>
      </header>

      <div className="tv-monitor-layout">
        <section aria-label="Luồng giám sát và điều khiển" className="tv-monitor-primary">
          {notice && (
            <div
              className={`tv-monitor-notice tv-monitor-notice--${notice.type}`}
              role={notice.type === 'success' ? 'status' : 'alert'}
            >
              {notice.text}
            </div>
          )}

          <div
            aria-label="Video do AI phân tích"
            className="tv-monitor-video-frame"
            role="group"
          >
            {isMonitorMockMode ? (
              <MockCamera streamStatus={streamStatus} />
            ) : streamStatus === 'error' || streamStatus === 'stopped' ? (
              <StreamFallback status={streamStatus} />
            ) : (
              <>
                {streamStatus === 'connecting' && (
                  <div className="tv-monitor-stream-loading">
                    <div>
                      <RefreshCw aria-hidden="true" className="animate-spin" size={22} />
                      <p>Đang kết nối luồng AI...</p>
                    </div>
                  </div>
                )}
                <img
                  alt="Luồng video do AI phân tích"
                  className="tv-monitor-stream-image"
                  onError={handleStreamError}
                  onLoad={() => setStreamStatus('analyzing')}
                  src={streamUrl}
                />
              </>
            )}
          </div>

          <div className="tv-monitor-controls">
            <div className="tv-monitor-controls__context">
              <span className="tv-monitor-controls__mark"><Waypoints aria-hidden="true" size={17} /></span>
              <div>
                <p>Điều khiển phiên</p>
                <span>{isMonitorMockMode ? 'Môi trường mô phỏng' : 'Phiên đang được giám sát'}</span>
              </div>
            </div>
            <div className="tv-monitor-controls__actions">
              <button
                className="tv-monitor-button tv-monitor-button--report"
                onClick={() => navigate(`/violations?sessionId=${encodeURIComponent(sessionId)}`)}
                type="button"
              >
                <History aria-hidden="true" size={17} />
                Xem báo cáo vi phạm
              </button>
              <button
                className="tv-monitor-button tv-monitor-button--stop"
                disabled={isStopping || sessionStatus === 'stopped'}
                onClick={handleStop}
                type="button"
              >
                {isStopping ? <RefreshCw aria-hidden="true" className="animate-spin" size={16} /> : <Square aria-hidden="true" size={15} />}
                {isStopping ? 'Đang dừng...' : 'Dừng xử lý'}
              </button>
            </div>
          </div>
        </section>

        <aside aria-label="Cảnh báo vi phạm của phiên" className="tv-monitor-feed">
          <header className="tv-monitor-feed__header">
            <div>
              <p className="tv-monitor-feed__kicker">Dòng sự kiện</p>
              <h2>Cảnh báo giao thông</h2>
              <p className="tv-monitor-feed__subtitle">Sự kiện nhận từ phiên này</p>
            </div>
            <div aria-label={`${violations.length} cảnh báo đang hiển thị`} className="tv-monitor-feed__count">
              <strong>{violations.length}</strong>
              <span>cảnh báo</span>
            </div>
          </header>

          {socketStatus === 'disconnected' && (
            <div className="tv-monitor-socket-notice">
              <Unplug aria-hidden="true" size={15} />
              <span>Kết nối gián đoạn. Cảnh báo đã nhận vẫn được giữ.</span>
            </div>
          )}

          {violations.length === 0 ? (
            <div className="tv-monitor-feed__empty">
              <span><Radio aria-hidden="true" size={19} /></span>
              <h3>Chưa có cảnh báo</h3>
              <p>
                {isMonitorMockMode
                  ? 'Sự kiện mô phỏng sẽ xuất hiện tại đây.'
                  : 'Các sự kiện mới của phiên sẽ xuất hiện tại đây.'}
              </p>
            </div>
          ) : (
            <div aria-label="Danh sách cảnh báo" className="tv-monitor-event-list" role="feed">
              {violations.map((item) => {
                const key = getViolationKey(item)
                return (
                  <ViolationCard
                    isNew={key === newestViolationKey}
                    item={item}
                    key={key}
                  />
                )
              })}
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}

function StatusPill({ label, value, tone }) {
  return (
    <span className={`tv-monitor-status-pill tv-monitor-status-pill--${tone}`}>
      <span aria-hidden="true" />
      <span className="tv-monitor-status-pill__label">{label}</span>
      <strong>{value}</strong>
    </span>
  )
}

function MockCamera({ streamStatus }) {
  return (
    <div className="tv-monitor-mock-camera">
      <div aria-hidden="true" className="tv-monitor-mock-camera__grid" />
      <div className="tv-monitor-mock-camera__rail">
        <span className="tv-monitor-mock-camera__label"><span />Luồng mô phỏng</span>
        <span>Hình minh họa · không phải camera trực tiếp</span>
      </div>
      <div aria-hidden="true" className="tv-monitor-mock-camera__road" />
      <div aria-hidden="true" className="tv-monitor-mock-camera__stop-line" />
      <div aria-hidden="true" className="tv-monitor-mock-camera__vehicle tv-monitor-mock-camera__vehicle--one">
        <span>TRACK_001</span>
      </div>
      <div aria-hidden="true" className="tv-monitor-mock-camera__vehicle tv-monitor-mock-camera__vehicle--two" />
      {streamStatus === 'stopped' && (
        <div className="tv-monitor-mock-camera__stopped">
          <div>
            <Square aria-hidden="true" size={23} />
            <p>Luồng mô phỏng đã dừng</p>
          </div>
        </div>
      )}
    </div>
  )
}

function StreamFallback({ status }) {
  return (
    <div className="tv-monitor-stream-fallback">
      <span><VideoOff aria-hidden="true" size={25} /></span>
      <p>
        {status === 'stopped' ? 'Phiên phân tích đã dừng' : 'Không thể tải luồng video'}
      </p>
      <small>
        {status === 'stopped'
          ? 'Phiên đã dừng và luồng không còn được hiển thị.'
          : 'Kiểm tra kết nối AI Worker và Backend.'}
      </small>
    </div>
  )
}

const ViolationCard = memo(function ViolationCard({ item, isNew }) {
  const meta = VIOLATION_META[item.violationType] || {
    label: 'Vi phạm khác',
    badge: 'border-slate-400/20 bg-slate-400/[0.08] text-slate-300',
    tone: 'other',
    icon: AlertTriangle,
  }
  const Icon = meta.icon
  const cropUrl = item.cropImageUrl
    ? (item.cropImageUrl.startsWith('http')
      ? item.cropImageUrl
      : `http://localhost:5000${item.cropImageUrl.startsWith('/') ? '' : '/'}${item.cropImageUrl}`)
    : '/mock/evidence-placeholder.svg'

  return (
    <article
      className={`tv-monitor-event tv-monitor-event--${meta.tone}`}
      data-new={isNew || undefined}
    >
      <div className="tv-monitor-event__image-frame">
        <img
          alt={`Ảnh bằng chứng ${meta.label}`}
          className="tv-monitor-event__image"
          decoding="async"
          loading="lazy"
          onError={(event) => {
            event.currentTarget.src = '/mock/evidence-placeholder.svg'
          }}
          src={cropUrl}
        />
      </div>

      <div className="tv-monitor-event__body">
        <div className="tv-monitor-event__topline">
          <span className={`tv-monitor-event__badge ${meta.badge}`}>
            <Icon aria-hidden="true" size={13} />
            <span className="tv-monitor-event__badge-label">{meta.label}</span>
          </span>
          <time>
            {Number.isFinite(Number(item.timestampInVideo))
              ? `${Number(item.timestampInVideo).toFixed(1)} giây`
              : 'Không rõ'}
          </time>
        </div>
        <div className="tv-monitor-event__vehicle">
          <span>{VEHICLE_LABELS[item.vehicleType] || item.vehicleType || 'Phương tiện khác'}</span>
          {item.violationType === 'SPEEDING' && item.recordedSpeed != null && item.speedLimit != null && (
            <strong>{item.recordedSpeed} / {item.speedLimit} km/h</strong>
          )}
        </div>
        <div className="tv-monitor-event__metadata">
          <span>Track ID</span>
          <code>{item.trackId || 'Không rõ'}</code>
        </div>
      </div>
    </article>
  )
})

export default MonitorPage
