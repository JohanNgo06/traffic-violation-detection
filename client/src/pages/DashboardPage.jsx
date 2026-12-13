import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Gauge,
  TrafficCone,
  Video,
  Waypoints,
} from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { violationLabels } from '../utils/violation.js'
import { vehicleDistribution, violationCounts } from '../services/dashboardData.js'
import { getDashboardData, isMockMode } from '../services/dashboardService.js'

const VIOLATION_COLORS = {
  RED_LIGHT: 'var(--tv-violation-red)',
  WRONG_LANE: 'var(--tv-violation-orange)',
  WRONG_WAY: 'var(--tv-violation-purple)',
  SPEEDING: 'var(--tv-violation-yellow)',
}

const VEHICLE_COLORS = {
  motorbike: 'var(--tv-vehicle-motorbike)',
  car: 'var(--tv-vehicle-car)',
  truck: 'var(--tv-vehicle-truck)',
  bus: 'var(--tv-vehicle-bus)',
  unknown: 'var(--tv-vehicle-unknown)',
}

function DashboardPage() {
  const [sessions, setSessions] = useState([])
  const [violations, setViolations] = useState([])
  const [skipped, setSkipped] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      setLoading(true)
      setError('')
      try {
        const [sessionData, violationData] = await getDashboardData(signal)
        if (!signal.aborted) {
          setSessions(sessionData.items)
          setViolations(violationData.items)
          setSkipped(sessionData.skipped + violationData.skipped)
        }
      } catch (requestError) {
        if (!signal.aborted) setError(requestError.message || 'Không thể tải dữ liệu tổng quan.')
      } finally {
        if (!signal.aborted) setLoading(false)
      }
    }
    load()
    return () => controller.abort()
  }, [attempt])

  const counts = violationCounts(violations)
  const redLight = counts.RED_LIGHT
  const laneAndWay = counts.WRONG_LANE + counts.WRONG_WAY
  const speeding = counts.SPEEDING

  const violationChart = [
    { type: 'RED_LIGHT', name: violationLabels.RED_LIGHT, shortName: 'Đèn đỏ', value: counts.RED_LIGHT },
    { type: 'WRONG_LANE', name: violationLabels.WRONG_LANE, shortName: 'Sai làn', value: counts.WRONG_LANE },
    { type: 'WRONG_WAY', name: violationLabels.WRONG_WAY, shortName: 'Ngược chiều', value: counts.WRONG_WAY },
    { type: 'SPEEDING', name: violationLabels.SPEEDING, shortName: 'Quá tốc độ', value: counts.SPEEDING },
  ]

  const vehicleChart = vehicleDistribution(violations)

  const cards = [
    { label: 'Tổng video', value: sessions.length, icon: Video, tone: 'video' },
    { label: 'Vượt đèn đỏ', value: redLight, icon: TrafficCone, tone: 'red-light' },
    { label: 'Sai làn / Ngược chiều', value: laneAndWay, icon: Waypoints, tone: 'lane' },
    { label: 'Chạy quá tốc độ', value: speeding, icon: Gauge, tone: 'speed' },
  ]
  const vehicleTotal = vehicleChart.reduce((total, item) => total + item.value, 0)

  return (
    <div className="tv-management-page tv-dashboard-page">
      <header className="tv-management-heading tv-dashboard-heading">
        <div>
          <p className="tv-management-kicker">Phân tích giao thông</p>
          <h2 className="tv-management-title">Toàn cảnh điều hành</h2>
          <p className="tv-management-description">Video và sự kiện vi phạm đã ghi nhận trong hệ thống.</p>
        </div>
        <div className="tv-dashboard-heading__meta">
          {isMockMode && <span className="tv-mode-badge">Dữ liệu mô phỏng</span>}
        </div>
      </header>

      {loading ? (
        <DashboardLoading />
      ) : error ? (
        <div className="tv-state-error-panel tv-dashboard-error" role="alert">
          <span className="tv-state-error-panel__mark" aria-hidden="true">!</span>
          <div>
            <h3>Không thể tải dữ liệu tổng quan</h3>
            <p>{error}</p>
            <button type="button" className="tv-evidence-button mt-3" onClick={() => setAttempt(n => n + 1)}>Thử lại</button>
          </div>
        </div>
      ) : (
        <>
          {skipped > 0 && (
            <div className="tv-state-error-panel" role="alert">
              <AlertTriangle aria-hidden="true" size={18} />
              <div>
                <h3>Dữ liệu chưa đầy đủ</h3>
                <p>Thống kê chỉ tính các bản ghi hợp lệ. Đã bỏ qua {skipped} bản ghi lỗi.</p>
              </div>
            </div>
          )}
          <section aria-label="Năm chỉ số tổng quan" className="tv-dashboard-overview">
            <article className="tv-dashboard-lead">
              <svg aria-hidden="true" className="tv-dashboard-lead__roads" viewBox="0 0 460 300" fill="none">
                <path className="tv-dashboard-lead__roadbed" d="M338 -32 192 332M-28 210h516" />
                <path className="tv-dashboard-lead__road-edge" d="M300 -32 154 332M376 -32 230 332M-28 165h516M-28 255h516" />
                <path className="tv-dashboard-lead__lane" d="M338 -32 192 332M-28 210h516" />
                <path className="tv-dashboard-lead__crosswalk" d="M286 170v30M296 170v30M306 170v30M316 170v30M326 170v30M336 170v30M346 170v30" />
              </svg>
              <div className="tv-dashboard-lead__top">
                <span className="tv-dashboard-lead__label">
                  <AlertTriangle aria-hidden="true" size={15} />
                  Tổng vi phạm
                </span>
                <span className="tv-dashboard-lead__unit">Sự kiện ghi nhận</span>
              </div>
              <div className="tv-dashboard-lead__reading">
                <strong>{violations.length}</strong>
                <span>vi phạm</span>
              </div>
              <div className="tv-dashboard-lead__foot">
                <span className="tv-dashboard-lead__rule" />
                <span>Phân loại theo nhóm sự kiện bên dưới</span>
              </div>
            </article>

            <div className="tv-dashboard-supporting" role="group" aria-label="Bốn chỉ số hỗ trợ">
              {cards.map(({ label, value, icon: Icon, tone }) => (
                <article className={`tv-dashboard-metric tv-dashboard-metric--${tone}`} key={label}>
                  <span className="tv-dashboard-metric__icon">
                    <Icon aria-hidden="true" size={17} strokeWidth={1.8} />
                  </span>
                  <div className="tv-dashboard-metric__reading">
                    <strong>{value}</strong>
                    <span>{label}</span>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section aria-label="Biểu đồ thống kê" className="tv-dashboard-charts">
            <ChartCard
              className="tv-chart-card--violations"
              title="Vi phạm theo nhóm"
              description="Số sự kiện đã ghi nhận theo loại"
            >
              {violations.length === 0 ? (
                <ChartEmpty message="Chưa có vi phạm để thống kê." />
              ) : (
                <div className="tv-dashboard-bar-chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={violationChart} margin={{ top: 12, right: 12, left: -18, bottom: 4 }}>
                      <defs>
                        {violationChart.map((item) => (
                          <linearGradient
                            id={`tv-violation-bar-${item.type}`}
                            key={item.type}
                            x1="0"
                            x2="0"
                            y1="0"
                            y2="1"
                          >
                            <stop offset="0%" stopColor={VIOLATION_COLORS[item.type]} />
                            <stop offset="100%" stopColor={VIOLATION_COLORS[item.type]} stopOpacity={0.58} />
                          </linearGradient>
                        ))}
                      </defs>
                      <CartesianGrid stroke="var(--tv-chart-grid)" strokeDasharray="3 5" vertical={false} />
                      <XAxis
                        axisLine={false}
                        dataKey="shortName"
                        tick={{ fill: 'var(--tv-chart-tick)', fontSize: 12 }}
                        tickLine={false}
                        tickMargin={10}
                      />
                      <YAxis
                        allowDecimals={false}
                        axisLine={false}
                        tick={{ fill: 'var(--tv-chart-tick)', fontSize: 12 }}
                        tickLine={false}
                        width={34}
                      />
                      <Tooltip content={<ChartTooltip unit="vi phạm" />} cursor={{ fill: 'var(--tv-chart-cursor)' }} />
                      <Bar dataKey="value" name="Số vi phạm" radius={[5, 5, 0, 0]} maxBarSize={48}>
                        {violationChart.map((item) => (
                          <Cell fill={`url(#tv-violation-bar-${item.type})`} key={item.type} />
                        ))}
                        <LabelList dataKey="value" fill="var(--tv-chart-label)" fontSize={12} position="top" />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
              {violations.length > 0 && (
                <ul aria-label="Chú giải loại vi phạm" className="tv-dashboard-violation-key">
                  {violationChart.map((item) => (
                    <li key={item.type}>
                      <span style={{ backgroundColor: VIOLATION_COLORS[item.type] }} />
                      {item.shortName}
                    </li>
                  ))}
                </ul>
              )}
            </ChartCard>

            <ChartCard
              className="tv-chart-card--vehicles"
              title="Phương tiện vi phạm"
              description="Tỷ lệ theo loại phương tiện"
            >
              {vehicleChart.length === 0 ? (
                <ChartEmpty message="Chưa có phương tiện vi phạm để thống kê." />
              ) : (
                <div className="tv-dashboard-donut-layout">
                  <div className="tv-dashboard-donut">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={vehicleChart}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={62}
                          outerRadius={96}
                          paddingAngle={3}
                          stroke="var(--tv-chart-hole)"
                          strokeWidth={2}
                          cornerRadius={4}
                        >
                          {vehicleChart.map((item) => (
                            <Cell fill={VEHICLE_COLORS[item.type]} key={item.type} />
                          ))}
                        </Pie>
                        <Tooltip content={<ChartTooltip unit="vi phạm" />} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="tv-dashboard-donut__total">
                      <strong>{vehicleTotal}</strong>
                      <span>Vi phạm</span>
                    </div>
                  </div>
                  <ul className="tv-dashboard-legend">
                    {vehicleChart.map((item) => (
                      <li key={item.type}>
                        <span className="tv-dashboard-legend__swatch" style={{ backgroundColor: VEHICLE_COLORS[item.type] }} />
                        <span className="tv-dashboard-legend__name">{item.name}</span>
                        <span className="tv-dashboard-legend__values">
                          <strong>{item.value}</strong>
                          {skipped === 0 && <small>{Math.round((item.value / vehicleTotal) * 100)}%</small>}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </ChartCard>
          </section>
        </>
      )}
    </div>
  )
}

function ChartCard({ title, description, className = '', children }) {
  return (
    <article className={`tv-chart-card ${className}`}>
      <header className="tv-chart-card__header">
        <div>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
      </header>
      {children}
    </article>
  )
}

function ChartTooltip({ active, payload, label, unit }) {
  if (!active || !payload?.length) return null
  const point = payload[0]
  const color = VIOLATION_COLORS[point.payload?.type]
    || VEHICLE_COLORS[point.payload?.type]
    || (typeof point.color === 'string' && !point.color.startsWith('url(') ? point.color : 'var(--tv-accent)')
  return (
    <div className="tv-chart-tooltip">
      <span className="tv-chart-tooltip__label">
        <i style={{ backgroundColor: color }} />
        {label || point.name}
      </span>
      <strong>{point.value} <small>{unit}</small></strong>
    </div>
  )
}

function ChartEmpty({ message }) {
  return (
    <div className="tv-chart-empty">
      <span className="tv-chart-empty__mark" aria-hidden="true" />
      <p>{message}</p>
    </div>
  )
}

function DashboardLoading() {
  return (
    <div className="tv-dashboard-loading" aria-label="Đang tải dữ liệu tổng quan" role="status">
      <section className="tv-dashboard-overview" aria-hidden="true">
        <div className="tv-dashboard-lead-skeleton" />
        <div className="tv-dashboard-supporting">
          {[1, 2, 3, 4].map((item) => <div className="tv-dashboard-metric-skeleton" key={item} />)}
        </div>
      </section>
      <section className="tv-dashboard-charts" aria-hidden="true">
        <div className="tv-chart-skeleton" />
        <div className="tv-chart-skeleton" />
      </section>
    </div>
  )
}

export default DashboardPage
