import { services } from '../api/apiConfig.js'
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
import { getViolationDetails, monitorEvent, vehicleCode, vehicleLabels, videoSeconds, violationLabels, violationTones } from '../utils/violation.js'
import { feedLimit, getViolationKey, rememberEvent } from '../utils/monitorFeed.js'
import { getSessions } from '../services/dashboardService.js'
import {
  connectMonitorSocket,
  isMonitorMockMode,
  stopConfirmed,
  stopMonitorSession,
} from '../services/monitorService.js'

const VIOLATION_META = {
  __proto__: null,
  RED_LIGHT: {
    badge: 'border-red-400/25 bg-red-400/[0.12] text-red-200',
    icon: TrafficCone,
  },
  WRONG_LANE: {
    badge: 'border-orange-400/25 bg-orange-400/[0.12] text-orange-200',
    icon: Waypoints,
  },
  WRONG_WAY: {
    badge: 'border-purple-400/25 bg-purple-400/[0.12] text-purple-200',
    icon: RefreshCw,
  },
  SPEEDING: {
    badge: 'border-yellow-400/25 bg-yellow-400/[0.12] text-yellow-200',
    icon: Gauge,
  },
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
  return <SessionMonitor key={sessionId} sessionId={sessionId} />
}

function SessionMonitor({ sessionId }) {
  const location = useLocation()
  const navigate = useNavigate()
  const launch = location.state?.sessionId === sessionId ? location.state : null
  const streamUrlFromUpload = launch?.streamUrl
  const sessionStatusFromNavigation = launch?.sessionStatus
  // URL bị từ chối khi start không được thay bằng stream mặc định.
  const streamUrl = isMonitorMockMode || streamUrlFromUpload === ''
    ? ''
    : services.streamUrl(streamUrlFromUpload, sessionId)

  const [streamStatus, setStreamStatus] = useState(
    isMonitorMockMode ? 'analyzing' : streamUrl ? 'connecting' : 'error',
  )
  const [socketStatus, setSocketStatus] = useState(
    isMonitorMockMode ? 'mock' : services.socket ? 'connecting' : 'disconnected',
  )
  const [sessionStatus, setSessionStatus] = useState(() => normalizeSessionStatus(sessionStatusFromNavigation))
  const [violations, setViolations] = useState([])
  const [newestViolationKey, setNewestViolationKey] = useState(null)
  const [stopState, setStopState] = useState('idle')
  const stopRequest = useRef(null)
  const isStopping = stopState === 'stopping'
  const stopped = stopState === 'confirmed' || sessionStatus === 'stopped'
  const mockStopped = isMonitorMockMode && stopped
  const [notice, setNotice] = useState(null)
  const knownViolationKeys = useRef(new Set())
  const mockIndex = useRef(0)
  const statusRequest = useRef(null)

  const addViolation = useCallback((payload) => {
    if (!payload || payload.sessionId !== sessionId) return
    const event = monitorEvent(payload)
    const key = getViolationKey(event)
    if (!rememberEvent(knownViolationKeys.current, key)) return
    setNewestViolationKey(key)
    setViolations(current => [event, ...current.slice(0, feedLimit - 1)])
  }, [sessionId])

  useEffect(() => {
    if (isMonitorMockMode) {
      if (mockStopped) return undefined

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

    return () => {
      socket?.removeAllListeners()
      socket?.disconnect()
    }
  }, [addViolation, sessionId, mockStopped])

  useEffect(() => {
    if (sessionStatusFromNavigation) return
    const request = new AbortController()
    statusRequest.current = request
    getSessions(request.signal)
      .then(({ items }) => {
        if (request.signal.aborted) return
        const session = items.find(item => item._id === sessionId)
        setSessionStatus(normalizeSessionStatus(session?.status || session?.processingStatus))
      })
      .catch(() => {
        if (!request.signal.aborted) setSessionStatus('unknown')
      })
    return () => request.abort()
  }, [sessionId, sessionStatusFromNavigation])

  useEffect(() => () => stopRequest.current?.abort(), [])

  async function handleStop() {
    if (stopped || stopRequest.current) return
    const request = new AbortController()
    stopRequest.current = request
    setNotice(null)
    setStopState('stopping')
    try {
      const result = await stopMonitorSession(sessionId, request.signal)
      if (request.signal.aborted) return
      if (!stopConfirmed(result, sessionId)) {
        throw new Error('Máy chủ chưa xác nhận dừng phiên này. Hãy kiểm tra trước khi thử lại.')
      }
      statusRequest.current?.abort()
      const status = normalizeSessionStatus(result.session?.status)
      if (result.session?.status) setSessionStatus(status)
      setStopState('confirmed')
      setStreamStatus('stopped')
      setNotice({
        type: 'success',
        text: status === 'pending'
          ? 'Đã dừng lượt xử lý này. Máy chủ đã đưa phiên về trạng thái chờ.'
          : 'Đã dừng xử lý phiên giám sát.',
      })
    } catch (error) {
      if (request.signal.aborted) return
      stopRequest.current = null
      setStopState('idle')
      setNotice({
        type: 'error',
        text: error.isAxiosError && !error.response
          ? 'Mất kết nối hoặc hết thời gian chờ. Chưa xác nhận được kết quả dừng. Hãy kiểm tra phiên trước khi thử lại.'
          : error.message || 'Không thể dừng xử lý. Vui lòng thử lại.',
      })
    }
  }

  function handleStreamError() {
    setStreamStatus('error')
  }

  const normalizedSessionStatus = stopped ? 'stopped' : sessionStatus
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
              <StreamFallback status={streamStatus} configured={Boolean(streamUrl)} />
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
                  referrerPolicy="no-referrer"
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
                <span>{stopped ? 'Lượt xử lý đã dừng' : isMonitorMockMode ? 'Môi trường mô phỏng' : 'Phiên đang được giám sát'}</span>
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
                disabled={isStopping || stopped}
                onClick={handleStop}
                type="button"
              >
                {isStopping ? <RefreshCw aria-hidden="true" className="animate-spin" size={16} /> : <Square aria-hidden="true" size={15} />}
                {isStopping ? 'Đang dừng...' : stopped ? 'Đã dừng' : 'Dừng xử lý'}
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
              <span>{services.socket ? 'Kết nối gián đoạn. Cảnh báo đã nhận vẫn được giữ.' : 'Chưa cấu hình địa chỉ Socket.IO hợp lệ.'}</span>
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

function StreamFallback({ status, configured }) {
  return (
    <div className="tv-monitor-stream-fallback">
      <span><VideoOff aria-hidden="true" size={25} /></span>
      <p>
        {status === 'stopped' ? 'Phiên phân tích đã dừng' : 'Không thể tải luồng video'}
      </p>
      <small>
        {status === 'stopped'
          ? 'Phiên đã dừng và luồng không còn được hiển thị.'
          : configured ? 'Kiểm tra kết nối AI Worker và Backend.' : 'Thiếu hoặc sai địa chỉ luồng video. Hãy kiểm tra VITE_STREAM_BASE_URL.'}
      </small>
    </div>
  )
}

const ViolationCard = memo(function ViolationCard({ item, isNew }) {
  const { plate, fine, repeatCount } = getViolationDetails(item)
  const meta = VIOLATION_META[item.violationType] || {
    badge: 'border-slate-400/20 bg-slate-400/[0.08] text-slate-300',
    icon: AlertTriangle,
  }
  const label = violationLabels[item.violationType] || 'Vi phạm khác'
  const tone = violationTones[item.violationType] || 'other'
  const Icon = meta.icon
  const time = videoSeconds(item.timestampInVideo)
  const cropUrl = services.mediaUrl(item.cropImageUrl) || '/mock/evidence-placeholder.svg'

  return (
    <article
      className={`tv-monitor-event tv-monitor-event--${tone}`}
      data-new={isNew || undefined}
    >
      <div className="tv-monitor-event__image-frame">
        <img
          referrerPolicy="no-referrer"
          alt={`Ảnh bằng chứng ${label}`}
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
          <strong className="tv-monitor-event__plate" data-unknown={!plate || undefined}>
            {plate ?? 'Chưa rõ biển'}
          </strong>
          <span>{vehicleLabels[vehicleCode(item.vehicleType)] || item.vehicleType || 'Phương tiện khác'}</span>
        </div>
        <div className="tv-monitor-event__violation">
          <span className={`tv-monitor-event__badge ${meta.badge}`}>
            <Icon aria-hidden="true" size={13} />
            <span className="tv-monitor-event__badge-label">{label}</span>
          </span>
          {item.violationType === 'SPEEDING' && item.recordedSpeed != null && item.speedLimit != null && (
            <strong>{item.recordedSpeed} / {item.speedLimit} km/h</strong>
          )}
        </div>
        <div className="tv-monitor-event__penalty">
          {fine === null ? (
            <span>Chưa xác định mức phạt</span>
          ) : (
            <span className="tv-monitor-event__fine"><span className="sr-only">Mức phạt </span>{fine}</span>
          )}
          {repeatCount !== null && (
            <span className="tv-monitor-event__repeat">Tái phạm lần {repeatCount}</span>
          )}
        </div>
        <div className="tv-monitor-event__metadata">
          <span>Track ID <code>{item.trackId ?? 'Không rõ'}</code></span>
          {time === null
            ? <span>Chưa xác định</span>
            : <time dateTime={`PT${time}S`}>{time.toFixed(1)} giây</time>}
        </div>
      </div>
    </article>
  )
})

export default MonitorPage
