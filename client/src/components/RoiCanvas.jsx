import ViolationDialog from './ViolationDialog.jsx'
import { services } from '../api/apiConfig.js'
import { memo, useEffect, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  ArrowRight,
  Box,
  Check,
  Download,
  Gauge,
  Minus,
  MoveRight,
  Pentagon,
  RotateCcw,
  TrafficCone,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import {
  buildRoiPayload,
  createDirectionVector,
  createEmptyRoiDraft,
  isValidNormalizedLightBox,
  isDirectionVectorWithinPolygon,
  isValidRoiLine,
  isValidRoiPolygon,
  migrateLegacyRoiConfig,
  normalizedLightBoxToPixels,
  pixelsToNormalizedLightBox,
  roiPayloadToDraft,
  validateRoiDraft,
  validateRoiPayload,
} from '../utils/roiGeometry.js'

const VEHICLE_TYPES = ['motorbike', 'car', 'truck', 'bus']

function samePoint(first, second) {
  return first?.[0] === second?.[0] && first?.[1] === second?.[1]
}

function safeFilename(value) {
  const cleaned = String(value || 'traffic-vision-roi')
    .split('')
    .map((character) => {
      const code = character.charCodeAt(0)
      return /[<>:"/\\|?*]/.test(character) || code < 32 ? '-' : character
    })
    .join('')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
  return cleaned || 'traffic-vision-roi'
}

function stableJson(value) {
  if (Array.isArray(value)) return value.map(stableJson)
  if (!value || typeof value !== 'object') return value
  return Object.keys(value).sort().reduce((result, key) => {
    result[key] = stableJson(value[key])
    return result
  }, {})
}

function RoiCanvas({ session, duration, onConfigChange, locked = false, localPreview, frameStatus, onFrameStatus }) {
  const [frameAttempt, setFrameAttempt] = useState(0)
  const canvasRef = useRef(null)
  const dragRef = useRef(null)
  const importRef = useRef(null)
  const fileInputRef = useRef(null)
  const skipClickRef = useRef(false)
  const completePolygonRef = useRef(null)
  const [tool, setTool] = useState('lane')
  const [activeGroup, setActiveGroup] = useState('lanes')
  const [config, setConfig] = useState(createEmptyRoiDraft)
  const [draftPolygon, setDraftPolygon] = useState([])
  const [draftStopLine, setDraftStopLine] = useState([])
  const [lightBoxPreview, setLightBoxPreview] = useState(null)
  const [directionPreview, setDirectionPreview] = useState(null)
  const [hoveredHandle, setHoveredHandle] = useState(null)
  const [draggingHandle, setDraggingHandle] = useState(null)
  const [roiMessage, setRoiMessage] = useState(null)
  const [selectedLaneIndex, setSelectedLaneIndex] = useState(0)
  const [laneEditor, setLaneEditor] = useState(null)
  const [intervalStart, setIntervalStart] = useState('')
  const [intervalEnd, setIntervalEnd] = useState('')
  const [intervalEditingIndex, setIntervalEditingIndex] = useState(null)

  const hasKnownFrameSize = Number.isInteger(Number(session.width)) &&
    Number(session.width) > 0 &&
    Number.isInteger(Number(session.height)) &&
    Number(session.height) > 0
  const width = Number(session.width) || 1280
  const height = Number(session.height) || 720
  const imageUrl = services.mediaUrl(session.firstFrameUrl)
  const canLoadFrame = Boolean(imageUrl && hasKnownFrameSize)
  const frameReady = localPreview || (canLoadFrame && frameStatus === 'ready')
  const frameFailed = !canLoadFrame || frameStatus === 'error'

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
    if (locked) return
    setConfig(typeof next === 'function' ? next : () => next)
  }

  function getOriginalPoint(event) {
    const canvas = canvasRef.current
    if (!canvas) return [0, 0]
    const rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return [0, 0]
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

  function getHandleRadius() {
    const canvas = canvasRef.current
    const rect = canvas?.getBoundingClientRect()
    return Math.max(14, rect?.width ? (width / rect.width) * 6 : 14)
  }

  function drawHandle(ctx, point, handle) {
    const isDragging = sameHandle(draggingHandle, handle)
    const isHovered = sameHandle(hoveredHandle, handle)
    const radius = getHandleRadius()
    ctx.beginPath()
    ctx.arc(point[0], point[1], radius + (isHovered || isDragging ? 2 : 0), 0, Math.PI * 2)
    ctx.fillStyle = isDragging ? '#f8fafc' : '#101a20'
    ctx.fill()
    ctx.lineWidth = Math.max(3, radius * 0.28)
    ctx.strokeStyle = handle.type === 'stopLine' ? '#f87171' : '#62b6a5'
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(point[0], point[1], Math.max(2, radius * 0.22), 0, Math.PI * 2)
    ctx.fillStyle = isDragging ? '#62b6a5' : '#e8f1ef'
    ctx.fill()
  }

  function withGroupOpacity(ctx, group, draw) {
    ctx.save()
    ctx.globalAlpha = activeGroup === group ? 1 : 0.25
    draw()
    ctx.restore()
  }

  function drawBox(ctx, box, color) {
    const [x1, y1, x2, y2] = box
    ctx.fillStyle = `${color}26`
    ctx.strokeStyle = color
    ctx.lineWidth = Math.max(3, width * 0.003)
    ctx.fillRect(x1, y1, x2 - x1, y2 - y1)
    ctx.strokeRect(x1, y1, x2 - x1, y2 - y1)
  }

  function drawCanvas() {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'

    withGroupOpacity(ctx, 'lanes', () => {
      config.lanes.forEach((lane, index) => {
        if (lane.polygon?.length > 2) {
          drawPolygon(ctx, lane.polygon, 'rgba(34,197,94,0.20)', '#22c55e', 4)
          drawLabel(ctx, lane.laneName || `Làn ${index + 1}`, lane.polygon[0], '#86efac')
        }
        if (lane.directionVector?.length === 2) {
          drawArrow(ctx, lane.directionVector[0], lane.directionVector[1], '#facc15', 5)
        }
      })

      if (draftPolygon.length > 0) {
        drawPolygon(ctx, draftPolygon, 'rgba(34,197,94,0.10)', '#22c55e', 4, true)
      }
      if (directionPreview?.length === 2) {
        drawArrow(ctx, directionPreview[0], directionPreview[1], '#facc15', 5)
      }

      if (tool === 'lane' && config.lanes[selectedLaneIndex]) {
        config.lanes[selectedLaneIndex].polygon.forEach((point, index) => {
          drawHandle(ctx, point, {
            type: 'lane',
            laneIndex: selectedLaneIndex,
            index,
          })
        })
      }
    })

    withGroupOpacity(ctx, 'redLight', () => {
      if (config.stopLine.length === 2) {
        drawLine(ctx, config.stopLine, '#ef4444', 5)
        if (tool === 'stopLine') {
          config.stopLine.forEach((point, index) => {
            drawHandle(ctx, point, { type: 'stopLine', index })
          })
        }
      } else if (draftStopLine.length === 1) {
        ctx.fillStyle = '#ef4444'
        ctx.beginPath()
        ctx.arc(draftStopLine[0][0], draftStopLine[0][1], 8, 0, Math.PI * 2)
        ctx.fill()
      }

      if (config.redLight.mode === 'ai' && config.redLight.lightBox) {
        const box = normalizedLightBoxToPixels(config.redLight.lightBox, width, height)
        if (box) drawBox(ctx, box, '#e2bd78')
      }
      if (lightBoxPreview) {
        const box = [
          Math.min(lightBoxPreview.start[0], lightBoxPreview.end[0]),
          Math.min(lightBoxPreview.start[1], lightBoxPreview.end[1]),
          Math.max(lightBoxPreview.start[0], lightBoxPreview.end[0]),
          Math.max(lightBoxPreview.start[1], lightBoxPreview.end[1]),
        ]
        if (box[0] !== box[2] && box[1] !== box[3]) drawBox(ctx, box, '#e2bd78')
      }
    })
  }

  useEffect(() => {
    drawCanvas()
  })

  function handleCanvasClick(event) {
    if (skipClickRef.current) {
      skipClickRef.current = false
      return
    }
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
      setDraftPolygon((points) => {
        if (samePoint(points[points.length - 1], point)) return points
        return [...points, point]
      })
      setRoiMessage(null)
    }
  }

  function completePolygon() {
    if (!isValidRoiPolygon(draftPolygon, width, height)) {
      setRoiMessage({
        type: 'error',
        text: 'Vùng cần có ít nhất 3 đỉnh hợp lệ, không tự cắt nhau và nằm trong khung hình.',
      })
      return
    }
    setRoiMessage(null)
    if (tool !== 'lane') return
    // Nút hoàn thành sẽ bị khóa khi xóa đa giác nháp sau khi đóng hộp thoại.
    canvasRef.current?.focus({ preventScroll: true })
    setLaneEditor({
      index: null,
      laneName: '',
      allowedVehicles: ['motorbike'],
      polygon: [...draftPolygon],
      directionVector: createDirectionVector(draftPolygon),
    })
  }

  completePolygonRef.current = completePolygon

  useEffect(() => {
    if (locked || !frameReady) return
    function handleKeyDown(event) {
      const target = event.target
      const isEditingText = target instanceof HTMLElement &&
        target.closest('input, textarea, select, [contenteditable="true"]')
      if (isEditingText || laneEditor) return

      if (event.ctrlKey && event.key.toLowerCase() === 'z' &&
          tool === 'lane' &&
          draftPolygon.length > 0) {
        event.preventDefault()
        setDraftPolygon((points) => points.slice(0, -1))
        setRoiMessage(null)
        return
      }

      const isButton = target instanceof HTMLElement && target.closest('button')
      if (event.key === 'Enter' &&
          !isButton &&
          tool === 'lane' &&
          draftPolygon.length >= 3) {
        event.preventDefault()
        completePolygonRef.current?.()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [draftPolygon.length, laneEditor, tool, locked, frameReady])

  function handleDoubleClick(event) {
    event.preventDefault()
    if (tool === 'lane') completePolygon()
  }

  function sameHandle(first, second) {
    return Boolean(first && second &&
      first.type === second.type &&
      first.index === second.index &&
      first.laneIndex === second.laneIndex)
  }

  function findHandle(point) {
    const maxDistance = getHandleRadius()
    const withinHandle = (handlePoint) =>
      Math.hypot(handlePoint[0] - point[0], handlePoint[1] - point[1]) <= maxDistance

    if (tool === 'stopLine') {
      const index = config.stopLine.findIndex(withinHandle)
      return index >= 0 ? { type: 'stopLine', index } : null
    }
    if (tool === 'lane') {
      const lane = config.lanes[selectedLaneIndex]
      if (!lane) return null
      const index = lane.polygon.findIndex(withinHandle)
      return index >= 0
        ? { type: 'lane', laneIndex: selectedLaneIndex, index }
        : null
    }
    return null
  }

  function moveHandle(drag, point) {
    updateConfig((current) => {
      if (drag.type === 'stopLine') {
        if (current.stopLine.length !== 2) return current
        const stopLine = current.stopLine.map((item, index) =>
          index === drag.index ? point : item,
        )
        return { ...current, stopLine }
      }

      const lane = current.lanes[drag.laneIndex]
      if (!lane || !lane.polygon[drag.index]) return current
      return {
        ...current,
        lanes: current.lanes.map((item, index) =>
          index === drag.laneIndex
            ? {
              ...item,
              polygon: item.polygon.map((vertex, vertexIndex) =>
                vertexIndex === drag.index ? point : vertex,
              ),
            }
            : item,
        ),
      }
    })
  }

  function handlePointerDown(event) {
    if (event.button !== 0) return
    const point = getOriginalPoint(event)
    const handle = findHandle(point)
    if (handle) {
      dragRef.current = { ...handle, pointerId: event.pointerId }
      skipClickRef.current = true
      setDraggingHandle(handle)
      setHoveredHandle(handle)
      event.currentTarget.style.cursor = 'grabbing'
      event.currentTarget.setPointerCapture(event.pointerId)
      event.preventDefault()
      return
    }
    if (tool === 'lightBox') {
      dragRef.current = { type: 'lightBox', start: point, pointerId: event.pointerId }
      setLightBoxPreview({ start: point, end: point })
      event.currentTarget.setPointerCapture(event.pointerId)
      event.preventDefault()
      return
    }
    if (tool !== 'direction' || !config.lanes[selectedLaneIndex]) return
    dragRef.current = { type: 'direction', start: point, pointerId: event.pointerId }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function handlePointerMove(event) {
    const drag = dragRef.current
    if (drag && drag.pointerId === event.pointerId) {
      const point = getOriginalPoint(event)
      if (drag.type === 'direction') {
        setDirectionPreview([drag.start, point])
      } else if (drag.type === 'lightBox') {
        setLightBoxPreview({ start: drag.start, end: point })
      } else {
        moveHandle(drag, point)
      }
      return
    }

    const handle = findHandle(getOriginalPoint(event))
    setHoveredHandle((current) => sameHandle(current, handle) ? current : handle)
    event.currentTarget.style.cursor = handle ? 'grab' : 'crosshair'
  }

  function handlePointerLeave(event) {
    if (dragRef.current) return
    setHoveredHandle(null)
    event.currentTarget.style.cursor = 'crosshair'
  }

  function handlePointerUp(event) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const point = getOriginalPoint(event)
    if (drag.type === 'direction') {
      const laneIndex = selectedLaneIndex
      if (config.lanes[laneIndex] && isValidRoiLine([drag.start, point], width, height)) {
        updateConfig((current) => ({
          ...current,
          lanes: current.lanes.map((lane, index) =>
            index === laneIndex
              ? { ...lane, directionVector: [drag.start, point] }
              : lane,
          ),
        }))
      }
      setDirectionPreview(null)
    } else if (drag.type === 'lightBox') {
      const lightBox = pixelsToNormalizedLightBox(drag.start, point, width, height)
      if (lightBox && isValidNormalizedLightBox(lightBox)) {
        updateConfig((current) => ({
          ...current,
          redLight: { ...current.redLight, lightBox },
        }))
        setRoiMessage({ type: 'success', text: 'Đã cập nhật khung đèn giao thông.' })
      } else {
        setRoiMessage({ type: 'error', text: 'Khung đèn cần có chiều rộng và chiều cao lớn hơn 0.' })
      }
      setLightBoxPreview(null)
    } else {
      moveHandle(drag, point)
      setDraggingHandle(null)
      window.setTimeout(() => {
        skipClickRef.current = false
      }, 0)
    }
    dragRef.current = null
    event.currentTarget.style.cursor = 'crosshair'
  }

  function handlePointerCancel(event) {
    if (!dragRef.current || dragRef.current.pointerId !== event.pointerId) return
    if (dragRef.current.type === 'direction') setDirectionPreview(null)
    if (dragRef.current.type === 'lightBox') setLightBoxPreview(null)
    setDraggingHandle(null)
    dragRef.current = null
    skipClickRef.current = false
    event.currentTarget.style.cursor = 'crosshair'
  }

  function saveLane() {
    if (!laneEditor?.laneName.trim()) return
    const lane = {
      laneName: laneEditor.laneName.trim(),
      allowedVehicles: laneEditor.allowedVehicles,
      polygon: laneEditor.polygon,
      directionVector: laneEditor.directionVector?.length === 2
        ? laneEditor.directionVector
        : createDirectionVector(laneEditor.polygon),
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
      directionVector: lane.directionVector?.length === 2
        ? lane.directionVector
        : createDirectionVector(lane.polygon),
    })
  }

  function reverseLaneDirection(index) {
    updateConfig((current) => ({
      ...current,
      lanes: current.lanes.map((lane, laneIndex) =>
        laneIndex === index
          ? {
            ...lane,
            directionVector: lane.directionVector?.length === 2
              ? [...lane.directionVector].reverse()
              : createDirectionVector(lane.polygon),
          }
          : lane,
      ),
    }))
  }

  function selectGroup(group) {
    setActiveGroup(group)
    setTool(group === 'lanes' ? 'lane' : group === 'redLight' ? 'stopLine' : 'select')
    setDraftPolygon([])
    setDraftStopLine([])
    setLightBoxPreview(null)
    setDirectionPreview(null)
    setHoveredHandle(null)
    setRoiMessage(null)
  }

  function saveInterval() {
    const start = Number(intervalStart)
    const end = Number(intervalEnd)
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start ||
        (Number.isFinite(duration) && duration > 0 && end > duration)) {
      setRoiMessage({
        type: 'error',
        text: 'Khoảng thời gian cần bắt đầu từ 0, kết thúc sau thời điểm bắt đầu và nằm trong thời lượng video.',
      })
      return
    }
    updateConfig((current) => ({
      ...current,
      redLight: {
        ...current.redLight,
        redLightIntervals: intervalEditingIndex === null
          ? [...current.redLight.redLightIntervals, [start, end]]
          : current.redLight.redLightIntervals.map((interval, index) =>
            index === intervalEditingIndex ? [start, end] : interval,
          ),
      },
    }))
    setIntervalStart('')
    setIntervalEnd('')
    setIntervalEditingIndex(null)
    setRoiMessage(null)
  }

  function demoPreset() {
    const stopY = Math.round(height * 0.58)
    const laneLeft = Math.round(width * 0.18)
    const laneRight = Math.round(width * 0.48)
    const bottomY = Math.round(height * 0.94)
    const lanePolygons = [
      [[laneLeft, stopY], [laneRight, stopY], [Math.round(laneRight * 1.02), bottomY], [Math.round(laneLeft * 0.8), bottomY]],
      [[laneRight, stopY], [Math.round(width * 0.78), stopY], [Math.round(width * 0.82), bottomY], [Math.round(laneRight * 1.02), bottomY]],
    ]
    updateConfig({
      ruleStates: { lanes: true, redLight: true },
      stopLine: [[Math.round(width * 0.12), stopY], [Math.round(width * 0.88), stopY]],
      redLight: {
        mode: 'manual',
        lightBox: null,
        redLightIntervals: [[10, 35]],
      },
      lanes: lanePolygons.map((polygon, index) => ({
        laneName: index === 0 ? 'Làn xe máy' : 'Làn ô tô',
        allowedVehicles: index === 0 ? ['motorbike'] : ['car', 'truck', 'bus'],
        polygon,
        directionVector: createDirectionVector(polygon),
      })),
      speedConfig: { enabled: true, speedLimit: 40 },
    })
    setActiveGroup('lanes')
    setTool('lane')
    setDraftPolygon([])
    setDraftStopLine([])
    setLightBoxPreview(null)
    setRoiMessage(null)
  }

  function exportJson() {
    const roiConfig = buildRoiPayload(config)
    const payload = {
      format: 'traffic-vision-roi',
      version: 2,
      frameSize: { width, height },
      frameSizeVerified: hasKnownFrameSize,
      roiConfig,
      draft: config,
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${safeFilename(session.title || session.name)}-roi.json`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    setRoiMessage({ type: 'success', text: 'Đã xuất cấu hình ROI dạng JSON.' })
  }

  useEffect(() => () => { importRef.current = null }, [locked])

  async function importJson(event) {
    if (locked) return
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    importRef.current = file

    try {
      if (!file.name.toLowerCase().endsWith('.json')) {
        throw new Error('Vui lòng chọn tệp có định dạng .json.')
      }
      if (file.size > 2 * 1024 * 1024) {
        throw new Error('Tệp cấu hình ROI vượt quá giới hạn 2 MB.')
      }
      const contents = await file.text()
      if (importRef.current !== file || !input.isConnected || input.disabled || input.closest('[inert]')) return
      let parsed
      try {
        parsed = JSON.parse(contents)
      } catch {
        throw new Error('Tệp JSON sai cú pháp hoặc không thể đọc.')
      }
      let importedDraft
      let dimensionsVerified = false
      let warnings = []

      if (parsed?.format === 'traffic-vision-roi') {
        if (![1, 2].includes(parsed.version) ||
            typeof parsed.frameSizeVerified !== 'boolean' ||
            !Number.isInteger(parsed.frameSize?.width) ||
            !Number.isInteger(parsed.frameSize?.height) ||
            parsed.frameSize.width <= 0 ||
            parsed.frameSize.height <= 0) {
          throw new Error('Thông tin phiên bản hoặc kích thước khung hình trong JSON không hợp lệ.')
        }
        if (parsed.frameSize.width !== width || parsed.frameSize.height !== height) {
          throw new Error(
            `Kích thước JSON là ${parsed.frameSize.width} × ${parsed.frameSize.height}, ` +
            `khác khung hình hiện tại ${width} × ${height}. Không thay đổi hoặc co giãn tọa độ.`,
          )
        }
        const importedConfig = parsed.roiConfig
        dimensionsVerified = parsed.frameSizeVerified && hasKnownFrameSize
        if (!dimensionsVerified) {
          warnings.push('Không thể xác minh đầy đủ kích thước khung hình nguồn hoặc hiện tại.')
        }
        if (parsed.version === 2) {
          const payloadError = validateRoiPayload(importedConfig, width, height, duration)
          if (payloadError) throw new Error(payloadError)
          if (parsed.draft) {
            importedDraft = parsed.draft
            const allowedDraftFields = new Set([
              'ruleStates',
              'lanes',
              'stopLine',
              'redLight',
              'speedConfig',
            ])
            if (!importedDraft || typeof importedDraft !== 'object' ||
                Array.isArray(importedDraft) ||
                Object.keys(importedDraft).some((field) => !allowedDraftFields.has(field))) {
              throw new Error('Phần cấu hình nháp trong JSON V2 không hợp lệ.')
            }
            if (!importedDraft.ruleStates ||
                Object.keys(importedDraft.ruleStates).some((field) =>
                  !['lanes', 'redLight'].includes(field),
                ) ||
                !importedDraft.redLight ||
                Object.keys(importedDraft.redLight).some((field) =>
                  !['mode', 'lightBox', 'redLightIntervals'].includes(field),
                ) ||
                !importedDraft.speedConfig ||
                Object.keys(importedDraft.speedConfig).some((field) =>
                  !['enabled', 'speedLimit'].includes(field),
                )) {
              throw new Error('Cấu hình luật trong phần nháp V2 chứa trường không được hỗ trợ.')
            }
            const structureError = validateRoiDraft({
              ...importedDraft,
              ruleStates: { lanes: true, redLight: true },
            }, width, height, duration)
            if (structureError) throw new Error(structureError)
            if (JSON.stringify(stableJson(buildRoiPayload(importedDraft))) !==
                JSON.stringify(stableJson(importedConfig))) {
              throw new Error('Cấu hình nháp và payload trong tệp không khớp.')
            }
          } else {
            const converted = roiPayloadToDraft(importedConfig)
            importedDraft = converted.draft
            warnings.push(...converted.warnings)
          }
        } else {
          const migrated = migrateLegacyRoiConfig(importedConfig, width, height)
          if (migrated.error) throw new Error(migrated.error)
          importedDraft = migrated.draft
          warnings.push(...migrated.warnings)
          warnings.push('Đã chuyển cấu hình ROI phiên bản 1 sang cấu trúc phiên bản 2.')
        }
      } else {
        warnings.push('Không có metadata kích thước khung hình nên không thể xác minh nguồn tọa độ.')
        if (parsed && typeof parsed === 'object' && 'redLightIntervals' in parsed) {
          const migrated = migrateLegacyRoiConfig(parsed, width, height)
          if (migrated.error) throw new Error(migrated.error)
          importedDraft = migrated.draft
          warnings.push(...migrated.warnings)
        } else {
          const payloadError = validateRoiPayload(parsed, width, height, duration)
          if (payloadError) throw new Error(payloadError)
          const converted = roiPayloadToDraft(parsed)
          importedDraft = converted.draft
          warnings.push(...converted.warnings)
        }
      }

      const validationError = validateRoiDraft(importedDraft, width, height, duration)
      if (validationError) throw new Error(validationError)

      const confirmation = [
        ...warnings,
        dimensionsVerified
          ? `Kích thước khung hình đã khớp (${width} × ${height}).`
          : 'Tọa độ sẽ được giữ nguyên và phải nằm trong khung hình hiện tại.',
        'Cấu hình ROI hiện tại sẽ bị thay thế. Bạn có muốn tiếp tục?',
      ].join('\n\n')
      if (!window.confirm(confirmation)) return

      updateConfig(importedDraft)
      setDraftPolygon([])
      setDraftStopLine([])
      setLightBoxPreview(null)
      setDirectionPreview(null)
      setLaneEditor(null)
      setSelectedLaneIndex(0)
      setRoiMessage({
        type: 'success',
        text: `Đã nhập cấu hình ROI V2. Chưa lưu lên máy chủ.${warnings.length ? ` ${warnings.join(' ')}` : ''}`,
      })
    } catch (error) {
      if (importRef.current !== file) return
      setRoiMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Không thể đọc tệp JSON.',
      })
    } finally {
      if (importRef.current === file) {
        importRef.current = null
        input.value = ''
      }
    }
  }

  const tools = activeGroup === 'lanes'
    ? [
      { id: 'lane', label: 'Vùng làn', icon: Pentagon },
      { id: 'direction', label: 'Hướng đi', icon: MoveRight },
    ]
    : activeGroup === 'redLight'
      ? [
        { id: 'stopLine', label: 'Vạch dừng', icon: Minus },
        ...(config.redLight.mode === 'ai'
          ? [{ id: 'lightBox', label: 'Khung đèn', icon: Box }]
          : []),
      ]
      : []

  return (
    <fieldset className="tv-roi-tool min-w-0" disabled={locked} inert={locked}>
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
                setLightBoxPreview(null)
                setDirectionPreview(null)
                setHoveredHandle(null)
                setRoiMessage(null)
              }}
              type="button"
            >
              <Icon aria-hidden="true" size={17} />
              {label}
            </button>
          ))}
        </div>
        <div className="tv-roi-toolbar__actions">
          {tool === 'lane' && (
            <button
              className="tv-roi-action tv-roi-action--complete"
              disabled={!isValidRoiPolygon(draftPolygon, width, height)}
              onClick={completePolygon}
              type="button"
            >
              <Check aria-hidden="true" size={16} />
              Hoàn thành vùng
            </button>
          )}
          <button className="tv-roi-action tv-roi-action--json" onClick={exportJson} type="button">
            <Download aria-hidden="true" size={16} />
            Xuất JSON
          </button>
          <button
            className="tv-roi-action tv-roi-action--json"
            onClick={() => fileInputRef.current?.click()}
            type="button"
          >
            <Upload aria-hidden="true" size={16} />
            Nhập JSON
          </button>
          <input
            accept=".json,application/json"
            aria-label="Chọn tệp cấu hình ROI JSON"
            className="sr-only"
            tabIndex={-1}
            onChange={importJson}
            ref={fileInputRef}
            type="file"
          />
          <button className="tv-roi-action tv-roi-action--demo" onClick={demoPreset} type="button">
            <ArrowRight aria-hidden="true" size={16} />
            Demo Preset
          </button>
          <button
            className="tv-roi-action tv-roi-action--reset"
            onClick={() => {
              updateConfig(createEmptyRoiDraft())
              setDraftPolygon([])
              setDraftStopLine([])
              setLightBoxPreview(null)
              setDirectionPreview(null)
              setSelectedLaneIndex(0)
              setActiveGroup('lanes')
              setTool('lane')
              setRoiMessage(null)
            }}
            type="button"
          >
            <RotateCcw aria-hidden="true" size={16} />
            Xóa cấu hình
          </button>
        </div>
      </div>
      {roiMessage && (
        <p
          aria-live="polite"
          className={`tv-roi-feedback tv-roi-feedback--${roiMessage.type}`}
          role={roiMessage.type === 'error' ? 'alert' : 'status'}
        >
          {roiMessage.text}
        </p>
      )}

      <div className="tv-roi-workspace">
        <div className="tv-roi-stage">
          <div className="tv-roi-canvas-frame relative w-full overflow-hidden rounded-2xl border border-white/[0.08] bg-black" style={{ aspectRatio: `${width}/${height}` }}>
            {!localPreview && canLoadFrame && (
              <img
                referrerPolicy="no-referrer"
                key={frameAttempt}
                alt="Khung hình đầu tiên của video"
                className="absolute inset-0 h-full w-full object-fill"
                draggable="false"
                src={imageUrl}
                onLoad={({ currentTarget }) => onFrameStatus(
                  currentTarget.naturalWidth && currentTarget.naturalHeight ? 'ready' : 'error',
                )}
                onError={() => onFrameStatus('error')}
              />
            )}
            {!frameReady && (
              <div className="tv-roi-frame-message" role={frameFailed ? 'alert' : 'status'}>
                {!canLoadFrame ? 'Thiếu ảnh hoặc kích thước khung hình. Hãy chọn lại video.' :
                  frameFailed ? 'Không tải được khung hình. Cần có ảnh để vẽ và lưu ROI.' : 'Đang tải khung hình…'}
                {canLoadFrame && frameFailed && (
                  <button className="tv-upload-secondary" type="button" onClick={() => {
                    onFrameStatus('loading')
                    setFrameAttempt(value => value + 1)
                  }}>
                    Thử tải lại ảnh
                  </button>
                )}
              </div>
            )}
            <canvas
              inert={!frameReady}
              hidden={!frameReady}
              className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
              aria-label="Canvas thiết lập vùng giám sát"
              onPointerCancel={handlePointerCancel}
              onPointerDown={handlePointerDown}
              onPointerLeave={handlePointerLeave}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onClick={handleCanvasClick}
              onDoubleClick={handleDoubleClick}
              tabIndex={frameReady ? 0 : -1}
              ref={canvasRef}
            />
          </div>

          <p className="tv-roi-instructions">
            <span>Công cụ hiện tại</span>
            <strong>{tools.find((item) => item.id === tool)?.label || 'Cấu hình luật'}</strong>
            {tool === 'lane' && 'Click để thêm đỉnh; Enter hoặc double-click để hoàn thành. Ctrl + Z lùi một điểm.'}
            {tool === 'stopLine' && 'Click hai điểm để đặt vạch dừng; kéo điểm chốt để chỉnh sửa.'}
            {tool === 'lightBox' && 'Giữ và kéo theo mọi hướng để khoanh cụm đèn giao thông.'}
            {tool === 'direction' && 'Chọn một làn rồi giữ và kéo để vẽ lại hướng di chuyển.'}
            {activeGroup === 'speed' && 'AI ước lượng tự động; độ chính xác phụ thuộc vào video và cấu hình nhận diện.'}
          </p>
        </div>

        <aside aria-label="Cấu hình vùng giám sát" className="tv-roi-inspector">
          <section className={`tv-roi-panel tv-roi-law-card${activeGroup === 'lanes' ? ' is-active' : ''}`}>
            <header className="tv-roi-law-card__header">
              <button className="tv-roi-law-card__title" onClick={() => selectGroup('lanes')} type="button">
                <span className="tv-roi-panel__icon tv-roi-panel__icon--lane"><Pentagon aria-hidden="true" size={17} /></span>
                <span><strong>Phân làn &amp; Ngược chiều</strong><small>{config.lanes.length} làn đã cấu hình</small></span>
              </button>
              <label className="tv-roi-law-toggle">
                <input
                  aria-label="Phân làn và ngược chiều"
                  checked={config.ruleStates.lanes}
                  onChange={(event) => updateConfig((current) => ({
                    ...current,
                    ruleStates: { ...current.ruleStates, lanes: event.target.checked },
                  }))}
                  type="checkbox"
                />
                <span>{config.ruleStates.lanes ? 'Bật' : 'Tắt'}</span>
              </label>
            </header>
            {config.lanes.length > 0 ? (
              <div className="tv-roi-lane-list">
                {config.lanes.map((lane, index) => (
                  <div className={`tv-roi-lane${selectedLaneIndex === index ? ' is-selected' : ''}`} key={`${lane.laneName}-${index}`}>
                    <button className="tv-roi-lane__select" onClick={() => {
                      setSelectedLaneIndex(index)
                      selectGroup('lanes')
                    }} type="button">
                      <strong>{lane.laneName}</strong>
                      <span>{lane.allowedVehicles.join(', ')}</span>
                      {!isDirectionVectorWithinPolygon(lane.polygon, lane.directionVector) && (
                        <small className="tv-roi-direction-warning">Hướng nằm ngoài vùng làn; hãy vẽ lại để xác nhận.</small>
                      )}
                    </button>
                    <div className="tv-roi-lane__actions">
                      <button
                        aria-label={`Đảo chiều mũi tên ${lane.laneName}`}
                        disabled={lane.directionVector?.length !== 2}
                        onClick={() => reverseLaneDirection(index)}
                        type="button"
                      >
                        <ArrowLeftRight aria-hidden="true" size={14} />
                      </button>
                      <button aria-label={`Sửa làn ${lane.laneName}`} onClick={() => editLane(index)} type="button">Sửa</button>
                      <button aria-label={`Xóa ${lane.laneName}`} onClick={() => deleteLane(index)} type="button">
                        <Trash2 aria-hidden="true" size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="tv-roi-empty">Vẽ đa giác trên khung hình để thêm làn. Hướng gợi ý sẽ xuất hiện khi lưu.</p>
            )}
          </section>

          <section className={`tv-roi-panel tv-roi-law-card${activeGroup === 'redLight' ? ' is-active' : ''}`}>
            <header className="tv-roi-law-card__header">
              <button className="tv-roi-law-card__title" onClick={() => selectGroup('redLight')} type="button">
                <span className="tv-roi-panel__icon tv-roi-panel__icon--signal"><TrafficCone aria-hidden="true" size={17} /></span>
                <span><strong>Vượt đèn đỏ</strong><small>Vạch dừng và trạng thái đèn</small></span>
              </button>
              <label className="tv-roi-law-toggle">
                <input
                  aria-label="Vượt đèn đỏ"
                  checked={config.ruleStates.redLight}
                  onChange={(event) => updateConfig((current) => ({
                    ...current,
                    ruleStates: { ...current.ruleStates, redLight: event.target.checked },
                  }))}
                  type="checkbox"
                />
                <span>{config.ruleStates.redLight ? 'Bật' : 'Tắt'}</span>
              </label>
            </header>
            <div className="tv-roi-setup-state">
              <span />
              {config.stopLine.length === 2
                ? 'Vạch dừng đã thiết lập'
                : draftStopLine.length === 1
                  ? 'Đang chờ điểm thứ hai'
                  : 'Chưa có vạch dừng'}
            </div>
            <button className="tv-roi-inline-action" onClick={() => {
              selectGroup('redLight')
              setTool('stopLine')
            }} type="button">
              <Minus aria-hidden="true" size={15} /> Vẽ hoặc chỉnh vạch dừng
            </button>
            <div aria-label="Chế độ nhận diện đèn đỏ" className="tv-roi-mode-switch" role="group">
              <button
                aria-pressed={config.redLight.mode === 'ai'}
                className={config.redLight.mode === 'ai' ? 'is-selected' : ''}
                onClick={() => {
                  updateConfig((current) => ({ ...current, redLight: { ...current.redLight, mode: 'ai' } }))
                  selectGroup('redLight')
                }}
                type="button"
              >AI tự động</button>
              <button
                aria-pressed={config.redLight.mode === 'manual'}
                className={config.redLight.mode === 'manual' ? 'is-selected' : ''}
                onClick={() => {
                  updateConfig((current) => ({ ...current, redLight: { ...current.redLight, mode: 'manual' } }))
                  selectGroup('redLight')
                }}
                type="button"
              >Thủ công</button>
            </div>
            {config.redLight.mode === 'ai' ? (
              <div className="tv-roi-lightbox-controls">
                <p>AI tự tìm cụm đèn nếu không có khung chỉ định.</p>
                <div className="tv-roi-lightbox-controls__actions">
                  <button className="tv-roi-inline-action" onClick={() => {
                    selectGroup('redLight')
                    setTool('lightBox')
                  }} type="button">
                    <Box aria-hidden="true" size={15} /> {config.redLight.lightBox ? 'Vẽ lại khung đèn' : 'Khoanh cụm đèn'}
                  </button>
                  {config.redLight.lightBox && (
                    <button className="tv-roi-icon-action" onClick={() => {
                      updateConfig((current) => ({ ...current, redLight: { ...current.redLight, lightBox: null } }))
                      setRoiMessage({ type: 'success', text: 'Đã xóa khung đèn.' })
                    }} type="button">
                      <Trash2 aria-hidden="true" size={14} /> Xóa khung
                    </button>
                  )}
                </div>
                {config.redLight.lightBox && (
                  <small className="tv-roi-coordinate-note">Khung đèn đã khoanh · tọa độ chuẩn hóa</small>
                )}
              </div>
            ) : (
              <div className="tv-roi-manual-intervals">
                <p>Nhập các khoảng đèn đỏ theo giây của video.</p>
                <div className="tv-roi-number-grid">
                  <NumberInput label="Bắt đầu (giây)" value={intervalStart} onChange={setIntervalStart} />
                  <NumberInput label="Kết thúc (giây)" value={intervalEnd} onChange={setIntervalEnd} />
                </div>
                <button className="tv-roi-add-button" onClick={saveInterval} type="button">
                  {intervalEditingIndex === null ? 'Thêm khoảng' : 'Lưu khoảng'}
                </button>
                <div className="tv-roi-interval-list">
                  {config.redLight.redLightIntervals.length ? config.redLight.redLightIntervals.map((interval, index) => (
                    <div className="tv-roi-interval" key={`${interval[0]}-${interval[1]}-${index}`}>
                      <span>{interval[0]}–{interval[1]} giây</span>
                      <div>
                        <button aria-label={`Sửa khoảng ${interval[0]} đến ${interval[1]} giây`} onClick={() => {
                          setIntervalStart(String(interval[0]))
                          setIntervalEnd(String(interval[1]))
                          setIntervalEditingIndex(index)
                          selectGroup('redLight')
                        }} type="button">Sửa</button>
                        <button
                          aria-label="Xóa khoảng thời gian"
                          onClick={() => {
                            updateConfig((current) => ({
                              ...current,
                              redLight: {
                                ...current.redLight,
                                redLightIntervals: current.redLight.redLightIntervals.filter((_, i) => i !== index),
                              },
                            }))
                            if (intervalEditingIndex === index) {
                              setIntervalEditingIndex(null)
                              setIntervalStart('')
                              setIntervalEnd('')
                            } else if (intervalEditingIndex !== null && intervalEditingIndex > index) {
                              setIntervalEditingIndex((current) => current - 1)
                            }
                          }}
                          type="button"
                        ><Trash2 aria-hidden="true" size={14} /></button>
                      </div>
                    </div>
                  )) : <p className="tv-roi-empty">Chưa thêm khoảng thời gian.</p>}
                </div>
              </div>
            )}
          </section>

          <section className={`tv-roi-panel tv-roi-law-card${activeGroup === 'speed' ? ' is-active' : ''}`}>
            <header className="tv-roi-law-card__header">
              <button className="tv-roi-law-card__title" onClick={() => selectGroup('speed')} type="button">
                <span className="tv-roi-panel__icon tv-roi-panel__icon--speed"><Gauge aria-hidden="true" size={17} /></span>
                <span><strong>Quá tốc độ</strong><small>AI ước lượng tốc độ xe tự động</small></span>
              </button>
              <label className="tv-roi-law-toggle">
                <input
                  aria-label="Quá tốc độ"
                  checked={config.speedConfig.enabled}
                  onChange={(event) => updateConfig((current) => ({
                    ...current,
                    speedConfig: { ...current.speedConfig, enabled: event.target.checked },
                  }))}
                  type="checkbox"
                />
                <span>{config.speedConfig.enabled ? 'Bật' : 'Tắt'}</span>
              </label>
            </header>
            <NumberInput
              label="Giới hạn tốc độ (km/h)"
              value={config.speedConfig.speedLimit}
              onChange={(value) => updateConfig((current) => ({
                ...current,
                speedConfig: {
                  ...current.speedConfig,
                  speedLimit: value === '' ? '' : Number(value),
                },
              }))}
            />
            <p className="tv-roi-estimator-note">Tốc độ là giá trị ước lượng của AI, không phải phép đo tuyệt đối.</p>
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
    </fieldset>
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
  const nameRef = useRef(null)

  function toggleVehicle(vehicle) {
    setEditor((current) => ({
      ...current,
      allowedVehicles: current.allowedVehicles.includes(vehicle)
        ? current.allowedVehicles.filter((item) => item !== vehicle)
        : [...current.allowedVehicles, vehicle],
    }))
  }

  return (
    <ViolationDialog
      className="tv-roi-lane-dialog"
      titleId="roi-lane-dialog-title"
      initialFocus={nameRef}
      onDismiss={onClose}
    >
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
          ref={nameRef}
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
    </ViolationDialog>
  )
}

// Đưa bản nháp lên UploadPage không cần vẽ lại cùng một cấu hình lần thứ hai.
export default memo(RoiCanvas)
