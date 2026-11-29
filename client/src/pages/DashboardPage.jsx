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
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { getSessions, getViolations, isMockMode } from '../services/dashboardService.js'

const VEHICLE_COLORS = {
  motorbike: '#60a5fa',
  car: '#34d399',
  truck: '#fbbf24',
  bus: '#c084fc',
}

function DashboardPage() {
  const [sessions, setSessions] = useState([])
  const [violations, setViolations] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError('')
      try {
        const [sessionData, violationData] = await Promise.all([getSessions(), getViolations()])
        if (active) {
          setSessions(sessionData)
          setViolations(violationData)
        }
      } catch (requestError) {
        if (active) setError(requestError.message || 'Không thể tải dữ liệu tổng quan.')
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => { active = false }
  }, [])

  const redLight = violations.filter((item) => item.violationType === 'RED_LIGHT').length
  const laneAndWay = violations.filter((item) =>
    item.violationType === 'WRONG_LANE' || item.violationType === 'WRONG_WAY',
  ).length
  const speeding = violations.filter((item) => item.violationType === 'SPEEDING').length

  const violationChart = [
    { name: 'Vượt đèn đỏ', shortName: 'Đèn đỏ', value: redLight },
    { name: 'Đi sai làn', shortName: 'Sai làn', value: violations.filter((item) => item.violationType === 'WRONG_LANE').length },
    { name: 'Đi ngược chiều', shortName: 'Ngược chiều', value: violations.filter((item) => item.violationType === 'WRONG_WAY').length },
    { name: 'Chạy quá tốc độ', shortName: 'Quá tốc độ', value: speeding },
  ]

  const vehicleChart = [
    ['motorbike', 'Xe máy'],
    ['car', 'Ô tô'],
    ['truck', 'Xe tải'],
    ['bus', 'Xe buýt'],
  ].map(([type, label]) => ({
    name: label,
    value: violations.filter((item) => item.vehicleType === type).length,
  })).filter((item) => item.value > 0)

  const cards = [
    { label: 'Tổng video', value: sessions.length, icon: Video, color: 'text-blue-300 bg-blue-400/[0.08]' },
    { label: 'Tổng vi phạm', value: violations.length, icon: AlertTriangle, color: 'text-rose-300 bg-rose-400/[0.08]' },
    { label: 'Vượt đèn đỏ', value: redLight, icon: TrafficCone, color: 'text-red-300 bg-red-400/[0.08]' },
    { label: 'Sai làn / Ngược chiều', value: laneAndWay, icon: Waypoints, color: 'text-orange-300 bg-orange-400/[0.08]' },
    { label: 'Chạy quá tốc độ', value: speeding, icon: Gauge, color: 'text-yellow-300 bg-yellow-400/[0.08]' },
  ]

  return (
    <div className="space-y-6">
      <section className="overflow-hidden rounded-2xl border border-white/[0.07] bg-gradient-to-br from-[#101d31] via-[#0d1727] to-[#0b1422] p-5 sm:p-7">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-blue-300">
          <span className="h-px w-5 bg-blue-400/70" />
          Tổng quan hệ thống
        </div>
        <div className="mt-3 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <h2 className="text-2xl font-semibold text-white">Trung tâm điều hành</h2>
            <p className="mt-2 text-sm text-slate-400">Theo dõi video và thống kê vi phạm trong hệ thống.</p>
          </div>
          {isMockMode && (
            <span className="w-fit rounded-full border border-amber-300/20 bg-amber-300/[0.08] px-3 py-1.5 text-xs font-medium text-amber-200">
              Dữ liệu mô phỏng
            </span>
          )}
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-400/20 bg-rose-400/[0.07] px-4 py-3 text-sm text-rose-200" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <LoadingState />
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {cards.map(({ label, value, icon: Icon, color }) => (
              <article className="rounded-2xl border border-white/[0.07] bg-[#0c1523] p-4" key={label}>
                <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${color}`}>
                  <Icon size={18} />
                </div>
                <p className="mt-4 text-2xl font-semibold text-white">{value}</p>
                <p className="mt-1 text-xs text-slate-500">{label}</p>
              </article>
            ))}
          </section>

          <section className="grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
            <ChartCard title="Thống kê loại vi phạm" empty={violations.length === 0}>
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={violationChart} margin={{ top: 20, right: 10, left: -15, bottom: 5 }}>
                  <CartesianGrid stroke="#334155" strokeDasharray="4 4" />
                  <XAxis dataKey="shortName" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <Tooltip contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 10 }} />
                  <Legend wrapperStyle={{ color: '#94a3b8', fontSize: 12 }} />
                  <Bar dataKey="value" name="Số vi phạm" fill="#3b82f6" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard title="Tỷ lệ phương tiện vi phạm" empty={vehicleChart.length === 0}>
              <ResponsiveContainer width="100%" height={300}>
                <PieChart>
                  <Pie
                    data={vehicleChart}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="48%"
                    innerRadius={55}
                    outerRadius={92}
                    paddingAngle={3}
                    label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                  >
                    {vehicleChart.map((item) => (
                      <Cell
                        color={VEHICLE_COLORS[item.name === 'Xe máy' ? 'motorbike' : item.name === 'Ô tô' ? 'car' : item.name === 'Xe tải' ? 'truck' : 'bus']}
                        fill={VEHICLE_COLORS[item.name === 'Xe máy' ? 'motorbike' : item.name === 'Ô tô' ? 'car' : item.name === 'Xe tải' ? 'truck' : 'bus']}
                        key={item.name}
                      />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 10 }} />
                  <Legend wrapperStyle={{ color: '#94a3b8', fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </ChartCard>
          </section>
        </>
      )}
    </div>
  )
}

function ChartCard({ title, empty, children }) {
  return (
    <article className="rounded-2xl border border-white/[0.07] bg-[#0c1523] p-4 sm:p-5">
      <h3 className="text-sm font-semibold text-slate-200">{title}</h3>
      {empty ? (
        <div className="flex h-[300px] items-center justify-center text-sm text-slate-500">Chưa có dữ liệu thống kê</div>
      ) : children}
    </article>
  )
}

function LoadingState() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
      {[1, 2, 3, 4, 5].map((item) => (
        <div className="h-28 animate-pulse rounded-2xl border border-white/[0.06] bg-white/[0.025]" key={item} />
      ))}
    </div>
  )
}

export default DashboardPage
