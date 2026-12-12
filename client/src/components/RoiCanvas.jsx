import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Gauge,
  Minus,
  MoveRight,
  Pentagon,
  RotateCcw,
  TrafficCone,
  Trash2,
  X,
} from 'lucide-react'

const VEHICLE_TYPES = ['motorbike', 'car', 'truck', 'bus']

const emptyConfig = () => ({
  stopLine: [],
  redLightIntervals: [],
  lanes: [],
  speedConfig: {
    enabled: false,
    speedLimit: 40,
    distanceMeters: 10,
    measurementZone: [],
  },
})

function RoiCanvas({ session, onConfigChange }) {
  const canvasRef = useRef(null)
  const dragRef = useRef(null)
  const [tool, setTool] = useState('stopLine')
  const [config, setConfig] = useState(emptyConfig)
  const [draftPolygon, setDraftPolygon] = useState([])
  const [draftStopLine, setDraftStopLine] = useState([])
  const [directionPreview, setDirectionPreview] = useState(null)
  const [selectedLaneIndex, setSelectedLaneIndex] = useState(0)
  const [laneEditor, setLaneEditor] = useState(null)
  const [intervalStart, setIntervalStart] = useState('')
  const [intervalEnd, setIntervalEnd] = useState('')

  const width = Number(session.width) || 1280
  const height = Number(session.height) || 720
  const imageUrl = session.firstFrameUrl
    ? (session.firstFrameUrl.startsWith('http')
      ? session.firstFrameUrl
      : `http://localhost:5000${session.firstFrameUrl.startsWith('/') ? '' : '/'}${session.firstFrameUrl}`)
    : ''

  useEffect(() => {
    onConfigChange?.(config)
  }, [config, onConfigChange])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.width = width
    canvas.height = height
  }, [width, height])

  function updateConfig(next) {
    setConfig(typeof next === 'function' ? next : () => next)
  }

  function getOriginalPoint(event) {
    const canvas = canvasRef.current
    const rect = canvas.getBoundingClientRect()
    const scaleX = width / rect.width
    const scaleY = height / rect.height
    const x = Math.round((event.clientX - rect.left) * scaleX)
    const y = Math.round((event.clientY - rect.top) * scaleY)
    return [
      Math.max(0, Math.min(width, x)),
      Math.max(0, Math.min(height, y)),
    ]
  }

  function drawLine(ctx, points, color, lineWidth) {
    ctx.strokeStyle = color
    ctx.lineWidth = lineWidth
    ctx.beginPath()
    ctx.moveTo(points[0][0], points[0][1])
    ctx.lineTo(points[1][0], points[1][1])
    ctx.stroke()
  }

  function drawArrow(ctx, start, end, color, lineWidth) {
    const angle = Math.atan2(end[1] - start[1], end[0] - start[0])
    const headLength = Math.max(24, width * 0.018)
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = lineWidth
    ctx.beginPath()
    ctx.moveTo(start[0], start[1])
    ctx.lineTo(end[0], end[1])
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(end[0], end[1])
    ctx.lineTo(end[0] - headLength * Math.cos(angle - Math.PI / 6), end[1] - headLength * Math.sin(angle - Math.PI / 6))
    ctx.lineTo(end[0] - headLength * Math.cos(angle + Math.PI / 6), end[1] - headLength * Math.sin(angle + Math.PI / 6))
    ctx.closePath()
    ctx.fill()
  }

  function drawPolygon(ctx, points, fill, stroke, lineWidth, open = false) {
    ctx.fillStyle = fill
    ctx.strokeStyle = stroke
    ctx.lineWidth = lineWidth
    ctx.beginPath()
    ctx.moveTo(points[0][0], points[0][1])
    points.slice(1).forEach(([x, y]) => ctx.lineTo(x, y))
    if (!open) ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }

  function drawLabel(ctx, text, point, color) {
    ctx.font = `${Math.max(18, width * 0.014)}px sans-serif`
    ctx.fillStyle = 'rgba(7,13,24,0.82)'
    const measured = ctx.measureText(text)
    const x = Math.max(4, point[0])
    const y = Math.max(30, point[1] - 10)
    ctx.fillRect(x - 4, y - 24, measured.width + 18, 34)
    ctx.fillStyle = color
    ctx.fillText(text, x + 5, y)
  }

  function drawCanvas(extra = {}) {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'

    if (config.stopLine.length === 2) {
      drawLine(ctx, config.stopLine, '#ef4444', 5)
    } else if (draftStopLine.length === 1) {
      ctx.fillStyle = '#ef4444'
      ctx.beginPath()
      ctx.arc(draftStopLine[0][0], draftStopLine[0][1], 8, 0, Math.PI * 2)
      ctx.fill()
    }

    config.lanes.forEach((lane, index) => {
      if (lane.polygon?.length > 2) {
        drawPolygon(ctx, lane.polygon, 'rgba(34,197,94,0.20)', '#22c55e', 4)
        drawLabel(ctx, lane.laneName || `Lane ${index + 1}`, lane.polygon[0], '#86efac')
      }
      if (lane.directionVector?.length === 2) {
        drawArrow(ctx, lane.directionVector[0], lane.directionVector[1], '#facc15', 5)
      }
    })

    if (draftPolygon.length > 0) {
      const draftColor = tool === 'speed' ? '#c084fc' : '#22c55e'
      const draftFill = tool === 'speed' ? 'rgba(168,85,247,0.10)' : 'rgba(34,197,94,0.10)'
      drawPolygon(ctx, draftPolygon, draftFill, draftColor, 4, true)
    }

    if (config.speedConfig.measurementZone?.length > 2) {
      drawPolygon(ctx, config.speedConfig.measurementZone, 'rgba(168,85,247,0.18)', '#c084fc', 4)
      drawLabel(ctx, `Tốc độ: ${config.speedConfig.speedLimit} km/h`, config.speedConfig.measurementZone[0], '#e9d5ff')
    } else if (extra.speedDraft?.length > 0) {
      drawPolygon(ctx, extra.speedDraft, 'rgba(168,85,247,0.10)', '#c084fc', 4, true)
    }

    if (directionPreview?.length === 2) {
      drawArrow(ctx, directionPreview[0], directionPreview[1], '#facc15', 5)
    }
  }

  useEffect(() => {
    drawCanvas()
  })

  function handleCanvasClick(event) {
    if (event.detail >= 2) return
    const point = getOriginalPoint(event)

    if (tool === 'stopLine') {
      if (draftStopLine.length === 0) {
        setDraftStopLine([point])
      } else if (draftStopLine.length === 1) {
        updateConfig((current) => ({ ...current, stopLine: [draftStopLine[0], point] }))
        setDraftStopLine([])
      }
    } else if (tool === 'lane') {
      setDraftPolygon((points) => [...points, point])
    } else if (tool === 'speed') {
      setDraftPolygon((points) => [...points, point])
    }
  }

  function completePolygon() {
    if (draftPolygon.length < 3) return
    if (tool === 'lane') {
      setLaneEditor({
        index: null,
        laneName: '',
        allowedVehicles: ['motorbike'],
        polygon: [...draftPolygon],
      })
    } else if (tool === 'speed') {
      updateConfig((current) => ({
        ...current,
        speedConfig: {
          ...current.speedConfig,
          enabled: true,
          measurementZone: [...draftPolygon],
        },
      }))
      setDraftPolygon([])
    }
  }

  function handleDoubleClick(event) {
    event.preventDefault()
    if (tool === 'lane' || tool === 'speed') completePolygon()
  }

  function handleMouseDown(event) {
    if (tool !== 'direction') return
    if (config.lanes.length === 0) return
    const start = getOriginalPoint(event)
    dragRef.current = { start }
  }

  function handleMouseMove(event) {
    if (tool !== 'direction' || !dragRef.current) return
    const end = getOriginalPoint(event)
    setDirectionPreview([dragRef.current.start, end])
  }

  function handleMouseUp(event) {
    if (tool !== 'direction' || !dragRef.current) return
    const start = dragRef.current.start
    const end = getOriginalPoint(event)
    const laneIndex = selectedLaneIndex >= 0 && selectedLaneIndex < config.lanes.length
      ? selectedLaneIndex
      : 0
    updateConfig((current) => ({
      ...current,
      lanes: current.lanes.map((lane, index) =>
        index === laneIndex
          ? { ...lane, directionVector: [start, end] }
          : lane,
      ),
    }))
    setDirectionPreview(null)
    dragRef.current = null
  }

  function saveLane() {
    if (!laneEditor?.laneName.trim()) return
    const lane = {
      laneName: laneEditor.laneName.trim(),
      allowedVehicles: laneEditor.allowedVehicles,
      polygon: laneEditor.polygon,
      directionVector: laneEditor.directionVector || [],
    }
    updateConfig((current) => ({
      ...current,
      lanes: laneEditor.index === null
        ? [...current.lanes, lane]
        : current.lanes.map((item, index) => index === laneEditor.index ? lane : item),
    }))
    setSelectedLaneIndex(laneEditor.index === null ? config.lanes.length : laneEditor.index)
    setLaneEditor(null)
    setDraftPolygon([])
  }

  function deleteLane(index) {
    updateConfig((current) => ({
      ...current,
      lanes: current.lanes.filter((_, laneIndex) => laneIndex !== index),
    }))
    setSelectedLaneIndex(0)
  }

  function editLane(index) {
    const lane = config.lanes[index]
    setLaneEditor({
      index,
      laneName: lane.laneName,
      allowedVehicles: [...lane.allowedVehicles],
      polygon: [...lane.polygon],
      directionVector: lane.directionVector,
    })
  }

  function addInterval() {
    const start = Number(intervalStart)
    const end = Number(intervalEnd)
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return
    updateConfig((current) => ({
      ...current,
      redLightIntervals: [...current.redLightIntervals, { startSec: start, endSec: end }],
    }))
    setIntervalStart('')
    setIntervalEnd('')
  }

  function demoPreset() {
    const stopY = Math.round(height * 0.58)
    const laneLeft = Math.round(width * 0.18)
    const laneRight = Math.round(width * 0.48)
    const bottomY = Math.round(height * 0.94)
    updateConfig({
      stopLine: [[Math.round(width * 0.12), stopY], [Math.round(width * 0.88), stopY]],
      redLightIntervals: [{ startSec: 10, endSec: 35 }],
      lanes: [
        {
          laneName: 'Lane_Motorbike',
          allowedVehicles: ['motorbike'],
          polygon: [[laneLeft, stopY], [laneRight, stopY], [Math.round(laneRight * 1.02), bottomY], [Math.round(laneLeft * 0.8), bottomY]],
          directionVector: [[Math.round(width * 0.32), Math.round(height * 0.86)], [Math.round(width * 0.34), Math.round(height * 0.64)]],
        },
        {
          laneName: 'Lane_Car',
          allowedVehicles: ['car', 'truck', 'bus'],
          polygon: [[laneRight, stopY], [Math.round(width * 0.78), stopY], [Math.round(width * 0.82), bottomY], [Math.round(laneRight * 1.02), bottomY]],
          directionVector: [[Math.round(width * 0.64), Math.round(height * 0.86)], [Math.round(width * 0.66), Math.round(height * 0.64)]],
        },
      ],
      speedConfig: {
        enabled: true,
        speedLimit: 40,
        distanceMeters: 10,
        measurementZone: [
          [Math.round(width * 0.42), Math.round(height * 0.66)],
          [Math.round(width * 0.70), Math.round(height * 0.66)],
          [Math.round(width * 0.72), bottomY],
          [Math.round(width * 0.40), bottomY],
        ],
      },
    })
    setDraftPolygon([])
    setDraftStopLine([])
  }

  const tools = [
    { id: 'stopLine', label: 'Vạch dừng', icon: Minus },
    { id: 'lane', label: 'Vùng làn', icon: Pentagon },
    { id: 'direction', label: 'Hướng đi', icon: MoveRight },
    { id: 'speed', label: 'Đo tốc độ', icon: Gauge },
  ]

  return (
    <div className="tv-roi-tool">
      <div className="tv-roi-toolbar">
        <div aria-label="Công cụ vẽ ROI" className="tv-roi-tool-group" role="group">
          {tools.map(({ id, label, icon: Icon }) => (
            <button
              aria-pressed={tool === id}
              className="tv-roi-tool-button"
              data-tool={id}
              key={id}
              onClick={() => {
                setTool(id)
                setDraftPolygon([])
                setDraftStopLine([])
                setDirectionPreview(null)
              }}
              type="button"
            >
              <Icon aria-hidden="true" size={17} />
              {label}
            </button>
          ))}
        </div>
        <div className="tv-roi-toolbar__actions">
          <button className="tv-roi-action tv-roi-action--demo" onClick={demoPreset} type="button">
            <ArrowRight aria-hidden="true" size={16} />
            Demo Preset
          </button>
          <button
            className="tv-roi-action tv-roi-action--reset"
            onClick={() => {
              updateConfig(emptyConfig())
              setDraftPolygon([])
              setDraftStopLine([])
              setDirectionPreview(null)
            }}
            type="button"
          >
            <RotateCcw aria-hidden="true" size={16} />
            Xóa cấu hình
          </button>
        </div>
      </div>

      <div className="tv-roi-workspace">
        <div className="tv-roi-stage">
          <div className="tv-roi-canvas-frame relative w-full overflow-hidden rounded-2xl border border-white/[0.08] bg-black" style={{ aspectRatio: `${width}/${height}` }}>
            {imageUrl ? (
              <img
                alt="Khung hình đầu tiên của video"
                className="absolute inset-0 h-full w-full object-fill"
                draggable="false"
                src={imageUrl}
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-500">Không có ảnh nền</div>
            )}
            <canvas
              className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
              onClick={handleCanvasClick}
              onDoubleClick={handleDoubleClick}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              ref={canvasRef}
            />
          </div>

          <p className="tv-roi-instructions">
            <span>Công cụ hiện tại</span>
            <strong>{tools.find((item) => item.id === tool)?.label}</strong>
            {tool === 'lane' && 'Click để thêm điểm, double-click để hoàn thành vùng làn.'}
            {tool === 'speed' && 'Double-click để hoàn thành vùng đo tốc độ.'}
            {tool === 'stopLine' && 'Click hai điểm trên khung hình để tạo vạch dừng.'}
            {tool === 'direction' && 'Chọn làn bên dưới, giữ chuột và kéo để đặt hướng đi.'}
          </p>
        </div>

        <aside aria-label="Cấu hình vùng giám sát" className="tv-roi-inspector">
          <section className="tv-roi-panel tv-roi-stop-panel">
            <div className="tv-roi-panel__heading">
              <span className="tv-roi-panel__icon tv-roi-panel__icon--stop"><Minus aria-hidden="true" size={16} /></span>
              <div>
                <h3>Vạch dừng</h3>
                <p>Đường tham chiếu tại giao lộ</p>
              </div>
            </div>
            <div
              aria-live="polite"
              className={`tv-roi-setup-state${config.stopLine.length === 2 ? ' is-set' : ''}`}
            >
              <span />
              {config.stopLine.length === 2
                ? 'Đã thiết lập · 2 điểm'
                : draftStopLine.length === 1
                  ? 'Đang chờ điểm thứ hai'
                  : 'Chưa thiết lập'}
            </div>
          </section>

          <section className="tv-roi-panel">
            <header className="tv-roi-panel__heading">
              <span className="tv-roi-panel__icon tv-roi-panel__icon--signal"><TrafficCone aria-hidden="true" size={17} /></span>
              <div>
                <h3>Khoảng thời gian đèn đỏ</h3>
                <p>Thời điểm tính theo video</p>
              </div>
            </header>
            <div className="tv-roi-number-grid">
              <NumberInput label="Bắt đầu (giây)" value={intervalStart} onChange={setIntervalStart} />
              <NumberInput label="Kết thúc (giây)" value={intervalEnd} onChange={setIntervalEnd} />
            </div>
            <button className="tv-roi-add-button" onClick={addInterval} type="button">Thêm khoảng</button>
            <div className="tv-roi-interval-list">
              {config.redLightIntervals.length ? config.redLightIntervals.map((interval, index) => (
                <div className="tv-roi-interval" key={`${interval.startSec}-${interval.endSec}-${index}`}>
                  <span>{interval.startSec}s — {interval.endSec}s</span>
                  <button
                    aria-label="Xóa khoảng thời gian"
                    onClick={() => updateConfig((current) => ({ ...current, redLightIntervals: current.redLightIntervals.filter((_, i) => i !== index) }))}
                    type="button"
                  >
                    <Trash2 aria-hidden="true" size={14} />
                  </button>
                </div>
              )) : (
                <p className="tv-roi-empty">Chưa thêm khoảng thời gian đèn đỏ.</p>
              )}
            </div>
          </section>

          <section className="tv-roi-panel">
            <header className="tv-roi-panel__heading">
              <span className="tv-roi-panel__icon tv-roi-panel__icon--speed"><Gauge aria-hidden="true" size={17} /></span>
              <div>
                <h3>Cấu hình tốc độ</h3>
                <p>Hiệu chuẩn vùng đo tốc độ</p>
              </div>
            </header>
            <label className="tv-roi-toggle">
              <input
                checked={config.speedConfig.enabled}
                onChange={(event) => updateConfig((current) => ({ ...current, speedConfig: { ...current.speedConfig, enabled: event.target.checked } }))}
                type="checkbox"
              />
              <span>Bật phát hiện SPEEDING</span>
            </label>
            <div className="tv-roi-number-grid">
              <NumberInput
                label="Giới hạn (km/h)"
                value={config.speedConfig.speedLimit}
                onChange={(value) => updateConfig((current) => ({ ...current, speedConfig: { ...current.speedConfig, speedLimit: Number(value) } }))}
              />
              <NumberInput
                label="Khoảng cách (m)"
                value={config.speedConfig.distanceMeters}
                onChange={(value) => updateConfig((current) => ({ ...current, speedConfig: { ...current.speedConfig, distanceMeters: Number(value) } }))}
              />
            </div>
          </section>

          <section className="tv-roi-panel tv-roi-lanes-panel">
            <header className="tv-roi-panel__heading">
              <span className="tv-roi-panel__icon tv-roi-panel__icon--lane"><Pentagon aria-hidden="true" size={17} /></span>
              <div>
                <h3>Vùng làn đường</h3>
                <p>{config.lanes.length} vùng đã thiết lập</p>
              </div>
            </header>
            {config.lanes.length > 0 ? (
              <div className="tv-roi-lane-list">
                {config.lanes.map((lane, index) => (
                  <div className={`tv-roi-lane${selectedLaneIndex === index ? ' is-selected' : ''}`} key={`${lane.laneName}-${index}`}>
                    <button className="tv-roi-lane__select" onClick={() => setSelectedLaneIndex(index)} type="button">
                      <strong>{lane.laneName}</strong>
                      <span>{lane.allowedVehicles.join(', ')}</span>
                    </button>
                    <div className="tv-roi-lane__actions">
                      <button onClick={() => editLane(index)} type="button">Sửa</button>
                      <button aria-label={`Xóa ${lane.laneName}`} onClick={() => deleteLane(index)} type="button">
                        <Trash2 aria-hidden="true" size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="tv-roi-empty">Chọn Vùng làn, thêm ít nhất 3 điểm trên khung hình rồi double-click để hoàn tất.</p>
            )}
          </section>
        </aside>
      </div>

      {laneEditor && (
        <LaneEditor
          editor={laneEditor}
          onClose={() => {
            setLaneEditor(null)
            setDraftPolygon([])
          }}
          onSave={saveLane}
          setEditor={setLaneEditor}
        />
      )}
    </div>
  )
}

function NumberInput({ label, value, onChange }) {
  return (
    <label className="tv-roi-number-field">
      {label}
      <input
        className="tv-roi-number-input"
        min="0"
        onChange={(event) => onChange(event.target.value)}
        type="number"
        value={value}
      />
    </label>
  )
}

function LaneEditor({ editor, onClose, onSave, setEditor }) {
  function toggleVehicle(vehicle) {
    setEditor((current) => ({
      ...current,
      allowedVehicles: current.allowedVehicles.includes(vehicle)
        ? current.allowedVehicles.filter((item) => item !== vehicle)
        : [...current.allowedVehicles, vehicle],
    }))
  }

  return (
    <div className="tv-roi-dialog-backdrop fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="roi-lane-dialog-title">
      <div className="tv-roi-lane-dialog w-full max-w-md rounded-2xl border border-white/[0.08] bg-[#0d1726] p-5 shadow-2xl">
        <div className="tv-roi-lane-dialog__header mb-5 flex items-center justify-between">
          <h3 id="roi-lane-dialog-title">{editor.index === null ? 'Thông tin làn đường' : 'Chỉnh sửa làn đường'}</h3>
          <button aria-label="Đóng" className="tv-roi-dialog-close rounded-lg p-2 text-slate-500 hover:bg-white/[0.05]" onClick={onClose} type="button">
            <X size={17} />
          </button>
        </div>
        <label className="tv-roi-dialog-field">
          Tên làn đường
          <input
            className="tv-roi-number-input"
            onChange={(event) => setEditor((current) => ({ ...current, laneName: event.target.value }))}
            value={editor.laneName}
          />
        </label>
        <fieldset className="tv-roi-vehicle-fieldset mt-4">
          <legend>Loại xe được phép</legend>
          <div className="tv-roi-vehicle-options grid grid-cols-2 gap-2">
            {VEHICLE_TYPES.map((vehicle) => (
              <label className="tv-roi-vehicle-option flex items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2.5 text-sm text-slate-300" key={vehicle}>
                <input
                  checked={editor.allowedVehicles.includes(vehicle)}
                  onChange={() => toggleVehicle(vehicle)}
                  type="checkbox"
                />
                {vehicle}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="tv-roi-lane-dialog__actions mt-5 flex justify-end gap-2">
          <button className="tv-roi-dialog-cancel rounded-xl border border-white/[0.08] px-4 py-2.5 text-sm text-slate-400" onClick={onClose} type="button">Hủy</button>
          <button
            className="tv-roi-dialog-save rounded-xl bg-blue-500 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            disabled={!editor.laneName.trim() || editor.allowedVehicles.length === 0}
            onClick={onSave}
            type="button"
          >
            Lưu làn
          </button>
        </div>
      </div>
    </div>
  )
}

export default RoiCanvas
