export function isValidRoiPoint(point, width, height) {
  return Array.isArray(point) &&
    point.length === 2 &&
    Number.isInteger(point[0]) &&
    Number.isInteger(point[1]) &&
    point[0] >= 0 &&
    point[0] <= width &&
    point[1] >= 0 &&
    point[1] <= height
}

export function isValidRoiLine(line, width, height) {
  return Array.isArray(line) &&
    line.length === 2 &&
    isValidRoiPoint(line[0], width, height) &&
    isValidRoiPoint(line[1], width, height) &&
    (line[0][0] !== line[1][0] || line[0][1] !== line[1][1])
}

function orientation(a, b, c) {
  const cross = (b[0] - a[0]) * (c[1] - a[1]) -
    (b[1] - a[1]) * (c[0] - a[0])
  return cross === 0 ? 0 : cross > 0 ? 1 : 2
}

function isOnSegment(a, b, point) {
  return point[0] >= Math.min(a[0], b[0]) &&
    point[0] <= Math.max(a[0], b[0]) &&
    point[1] >= Math.min(a[1], b[1]) &&
    point[1] <= Math.max(a[1], b[1])
}

function segmentsIntersect(a, b, c, d) {
  const first = orientation(a, b, c)
  const second = orientation(a, b, d)
  const third = orientation(c, d, a)
  const fourth = orientation(c, d, b)

  if (first !== second && third !== fourth) return true
  if (first === 0 && isOnSegment(a, b, c)) return true
  if (second === 0 && isOnSegment(a, b, d)) return true
  if (third === 0 && isOnSegment(c, d, a)) return true
  if (fourth === 0 && isOnSegment(c, d, b)) return true
  return false
}

export function isValidRoiPolygon(points, width, height) {
  if (!Array.isArray(points) ||
      points.length < 3 ||
      !points.every((point) => isValidRoiPoint(point, width, height))) {
    return false
  }

  const uniquePoints = new Set(points.map(([x, y]) => `${x},${y}`))
  if (uniquePoints.size < 3) return false

  let doubledArea = 0
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index]
    const next = points[(index + 1) % points.length]
    doubledArea += current[0] * next[1] - next[0] * current[1]
  }
  if (doubledArea === 0) return false

  for (let first = 0; first < points.length; first += 1) {
    const firstEnd = (first + 1) % points.length
    for (let second = first + 1; second < points.length; second += 1) {
      const secondEnd = (second + 1) % points.length
      if (first === second || firstEnd === second || secondEnd === first) continue
      if (segmentsIntersect(
        points[first],
        points[firstEnd],
        points[second],
        points[secondEnd],
      )) {
        return false
      }
    }
  }

  return true
}

export function validateRoiConfig(config, width, height) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return 'Cấu hình ROI phải là một đối tượng JSON.'
  }
  if (!Array.isArray(config.stopLine) ||
      (config.stopLine.length > 0 && !isValidRoiLine(config.stopLine, width, height))) {
    return 'Vạch dừng phải rỗng hoặc gồm hai điểm nguyên, khác nhau và nằm trong khung hình.'
  }
  if (!Array.isArray(config.redLightIntervals) ||
      config.redLightIntervals.some((interval) =>
        !interval ||
        typeof interval !== 'object' ||
        !Number.isFinite(interval.startSec) ||
        !Number.isFinite(interval.endSec) ||
        interval.startSec < 0 ||
        interval.endSec <= interval.startSec,
      )) {
    return 'Khoảng thời gian đèn đỏ không hợp lệ.'
  }
  if (!Array.isArray(config.lanes)) {
    return 'Danh sách làn đường không hợp lệ.'
  }

  for (const [index, lane] of config.lanes.entries()) {
    if (!lane || typeof lane !== 'object' ||
        typeof lane.laneName !== 'string' ||
        !lane.laneName.trim() ||
        !Array.isArray(lane.allowedVehicles) ||
        lane.allowedVehicles.length === 0 ||
        !lane.allowedVehicles.every((vehicle) =>
          typeof vehicle === 'string' && vehicle.trim(),
        )) {
      return `Thông tin làn đường ${index + 1} không hợp lệ.`
    }
    if (!isValidRoiPolygon(lane.polygon, width, height)) {
      return `Đa giác làn đường ${index + 1} không hợp lệ hoặc nằm ngoài khung hình.`
    }
    if (!Array.isArray(lane.directionVector) ||
        (lane.directionVector.length > 0 &&
          !isValidRoiLine(lane.directionVector, width, height))) {
      return `Hướng di chuyển của làn ${index + 1} không hợp lệ.`
    }
  }

  const speedConfig = config.speedConfig
  if (!speedConfig ||
      typeof speedConfig !== 'object' ||
      typeof speedConfig.enabled !== 'boolean' ||
      !Number.isFinite(speedConfig.speedLimit) ||
      speedConfig.speedLimit <= 0 ||
      !Number.isFinite(speedConfig.distanceMeters) ||
      speedConfig.distanceMeters <= 0 ||
      !Array.isArray(speedConfig.measurementZone)) {
    return 'Cấu hình tốc độ không hợp lệ.'
  }
  if (speedConfig.measurementZone.length > 0 &&
      !isValidRoiPolygon(speedConfig.measurementZone, width, height)) {
    return 'Vùng đo tốc độ không hợp lệ hoặc nằm ngoài khung hình.'
  }
  if (speedConfig.enabled && speedConfig.measurementZone.length === 0) {
    return 'Đã bật đo tốc độ nhưng chưa có vùng đo.'
  }

  return null
}

export function createEmptyRoiDraft() {
  return {
    ruleStates: {
      lanes: false,
      redLight: false,
    },
    lanes: [],
    stopLine: [],
    redLight: {
      mode: 'ai',
      lightBox: null,
      redLightIntervals: [],
    },
    speedConfig: {
      enabled: false,
      speedLimit: 40,
    },
  }
}

export function isValidNormalizedLightBox(lightBox) {
  return Array.isArray(lightBox) &&
    lightBox.length === 4 &&
    lightBox.every((value) => Number.isFinite(value) && value >= 0 && value <= 1) &&
    lightBox[0] < lightBox[2] &&
    lightBox[1] < lightBox[3]
}

export function pixelsToNormalizedLightBox(start, end, width, height) {
  if (!isValidRoiPoint(start, width, height) || !isValidRoiPoint(end, width, height)) {
    return null
  }
  const left = Math.min(start[0], end[0])
  const top = Math.min(start[1], end[1])
  const right = Math.max(start[0], end[0])
  const bottom = Math.max(start[1], end[1])
  if (left === right || top === bottom) return null
  return [left / width, top / height, right / width, bottom / height]
}

export function normalizedLightBoxToPixels(lightBox, width, height) {
  if (!isValidNormalizedLightBox(lightBox)) return null
  return [
    lightBox[0] * width,
    lightBox[1] * height,
    lightBox[2] * width,
    lightBox[3] * height,
  ]
}

function isPointInPolygon(point, polygon) {
  let inside = false
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
    const [x, y] = point
    const [previousX, previousY] = polygon[previous]
    const [currentX, currentY] = polygon[index]
    const intersects = (currentY > y) !== (previousY > y) &&
      x < ((previousX - currentX) * (y - currentY)) / (previousY - currentY) + currentX
    if (intersects) inside = !inside
  }
  return inside
}

export function isDirectionVectorWithinPolygon(polygon, directionVector) {
  return Array.isArray(polygon) &&
    polygon.length >= 3 &&
    polygon.every((point) =>
      Array.isArray(point) &&
      point.length === 2 &&
      Number.isFinite(point[0]) &&
      Number.isFinite(point[1]),
    ) &&
    Array.isArray(directionVector) &&
    directionVector.length === 2 &&
    directionVector.every((point) =>
      Array.isArray(point) &&
      point.length === 2 &&
      Number.isFinite(point[0]) &&
      Number.isFinite(point[1]) &&
      isPointInPolygon(point, polygon),
    )
}

export function createDirectionVector(polygon) {
  if (!Array.isArray(polygon) ||
      polygon.length < 3 ||
      !polygon.every((point) =>
        Array.isArray(point) &&
        point.length === 2 &&
        Number.isFinite(point[0]) &&
        Number.isFinite(point[1]),
      )) return []

  if (polygon.length === 4) {
    const edgeLengths = polygon.map((point, index) => {
      const next = polygon[(index + 1) % polygon.length]
      return Math.hypot(next[0] - point[0], next[1] - point[1])
    })
    const oppositePairs = [
      [0, 2],
      [1, 3],
    ]
    const imbalance = oppositePairs.map(([first, second]) =>
      Math.abs(edgeLengths[first] - edgeLengths[second]) /
      Math.max(edgeLengths[first], edgeLengths[second], 1),
    )
    const pairIndex = imbalance[0] >= imbalance[1] ? 0 : 1
    if (imbalance[pairIndex] >= 0.05) {
      const firstEdge = oppositePairs[pairIndex][0]
      const secondEdge = oppositePairs[pairIndex][1]
      const firstStart = polygon[firstEdge]
      const firstEnd = polygon[(firstEdge + 1) % 4]
      const secondStart = polygon[secondEdge]
      const secondEnd = polygon[(secondEdge + 1) % 4]
      const firstCenter = [
        (firstStart[0] + firstEnd[0]) / 2,
        (firstStart[1] + firstEnd[1]) / 2,
      ]
      const secondCenter = [
        (secondStart[0] + secondEnd[0]) / 2,
        (secondStart[1] + secondEnd[1]) / 2,
      ]
      for (const inset of [0.2, 0.3, 0.4]) {
        const start = [
          Math.round(firstCenter[0] + (secondCenter[0] - firstCenter[0]) * inset),
          Math.round(firstCenter[1] + (secondCenter[1] - firstCenter[1]) * inset),
        ]
        const end = [
          Math.round(secondCenter[0] - (secondCenter[0] - firstCenter[0]) * inset),
          Math.round(secondCenter[1] - (secondCenter[1] - firstCenter[1]) * inset),
        ]
        if (!sameRoiPoint(start, end) &&
            isPointInPolygon(start, polygon) &&
            isPointInPolygon(end, polygon)) {
          return [start, end]
        }
      }
    }
  }

  const center = polygon.reduce(
    ([x, y], point) => [x + point[0] / polygon.length, y + point[1] / polygon.length],
    [0, 0],
  )
  let covarianceX = 0
  let covarianceY = 0
  let covarianceXY = 0
  for (const [x, y] of polygon) {
    const offsetX = x - center[0]
    const offsetY = y - center[1]
    covarianceX += offsetX * offsetX
    covarianceY += offsetY * offsetY
    covarianceXY += offsetX * offsetY
  }

  const angle = 0.5 * Math.atan2(2 * covarianceXY, covarianceX - covarianceY)
  let axis = [Math.cos(angle), Math.sin(angle)]
  let orientationHint = 0
  for (let index = 1; index <= polygon.length; index += 1) {
    const previous = polygon[index - 1]
    const current = polygon[index % polygon.length]
    const projection = (current[0] - previous[0]) * axis[0] +
      (current[1] - previous[1]) * axis[1]
    if (Math.abs(projection) > 0.001) {
      orientationHint = projection
      break
    }
  }
  if (orientationHint < 0) axis = [-axis[0], -axis[1]]

  const projections = polygon.map(([x, y]) =>
    (x - center[0]) * axis[0] + (y - center[1]) * axis[1],
  )
  const minimum = Math.min(...projections)
  const maximum = Math.max(...projections)
  const span = maximum - minimum
  if (!Number.isFinite(span) || span < 3) return []

  for (let inset = 0.3; inset <= 0.45; inset += 0.05) {
    const low = minimum + span * inset
    const high = maximum - span * inset
    const startProjection = orientationHint < 0 ? high : low
    const endProjection = orientationHint < 0 ? low : high
    const start = [
      Math.round(center[0] + axis[0] * startProjection),
      Math.round(center[1] + axis[1] * startProjection),
    ]
    const end = [
      Math.round(center[0] + axis[0] * endProjection),
      Math.round(center[1] + axis[1] * endProjection),
    ]
    if (!sameRoiPoint(start, end) &&
        isPointInPolygon(start, polygon) &&
        isPointInPolygon(end, polygon)) {
      return [start, end]
    }
  }

  return []
}

function sameRoiPoint(first, second) {
  return first[0] === second[0] && first[1] === second[1]
}

function validateIntervals(intervals, duration) {
  if (!Array.isArray(intervals)) return 'Các khoảng đèn đỏ phải là danh sách.'
  for (const [index, interval] of intervals.entries()) {
    if (!Array.isArray(interval) ||
        interval.length !== 2 ||
        !Number.isFinite(interval[0]) ||
        !Number.isFinite(interval[1]) ||
        interval[0] < 0 ||
        interval[1] <= interval[0]) {
      return `Khoảng đèn đỏ ${index + 1} không hợp lệ.`
    }
    if (Number.isFinite(duration) && duration > 0 && interval[1] > duration) {
      return `Khoảng đèn đỏ ${index + 1} vượt quá thời lượng video (${duration.toFixed(1)} giây).`
    }
  }
  return null
}

export function validateRoiDraft(draft, width, height, duration, requireComplete = false) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
    return 'Cấu hình ROI phải là một đối tượng.'
  }
  if (!draft.ruleStates ||
      typeof draft.ruleStates.lanes !== 'boolean' ||
      typeof draft.ruleStates.redLight !== 'boolean' ||
      typeof draft.speedConfig?.enabled !== 'boolean') {
    return 'Trạng thái ba nhóm luật không hợp lệ.'
  }
  const anyRuleEnabled = draft.ruleStates.lanes ||
    draft.ruleStates.redLight ||
    draft.speedConfig.enabled
  if (requireComplete && !anyRuleEnabled) {
    return 'Bật ít nhất một nhóm luật trước khi bắt đầu phân tích.'
  }

  if (!Array.isArray(draft.lanes)) return 'Danh sách làn đường không hợp lệ.'
  if (draft.ruleStates.lanes && requireComplete && draft.lanes.length === 0) {
    return 'Bật Phân làn & Ngược chiều thì cần thiết lập ít nhất một làn đường.'
  }
  for (const [index, lane] of (draft.ruleStates.lanes ? draft.lanes : []).entries()) {
    if (!lane ||
        typeof lane.laneName !== 'string' ||
        !lane.laneName.trim() ||
        !Array.isArray(lane.allowedVehicles) ||
        lane.allowedVehicles.length === 0 ||
        !lane.allowedVehicles.every((vehicle) =>
          typeof vehicle === 'string' && vehicle.trim(),
        )) {
      return `Thông tin làn đường ${index + 1} không hợp lệ.`
    }
    if (!isValidRoiPolygon(lane.polygon, width, height)) {
      return `Đa giác làn đường ${index + 1} không hợp lệ hoặc nằm ngoài khung hình.`
    }
    if (lane.directionVector !== undefined &&
        (!Array.isArray(lane.directionVector) ||
          (lane.directionVector.length > 0 &&
            !isValidRoiLine(lane.directionVector, width, height)))) {
      return `Hướng di chuyển của làn ${index + 1} không hợp lệ.`
    }
  }

  if (!Array.isArray(draft.stopLine)) {
    return 'Vạch dừng phải là một danh sách tọa độ.'
  }
  if (draft.ruleStates.redLight &&
      draft.stopLine.length > 0 &&
      !isValidRoiLine(draft.stopLine, width, height)) {
    return 'Vạch dừng phải gồm hai điểm nguyên, khác nhau và nằm trong khung hình.'
  }
  if (draft.ruleStates.redLight && requireComplete &&
      !isValidRoiLine(draft.stopLine, width, height)) {
    return 'Bật Vượt đèn đỏ thì cần thiết lập vạch dừng.'
  }

  const redLight = draft.redLight
  if (!redLight || !['ai', 'manual'].includes(redLight.mode)) {
    return 'Cấu hình nhóm Vượt đèn đỏ không hợp lệ.'
  }
  if (draft.ruleStates.redLight) {
    if (redLight.lightBox !== null &&
        !isValidNormalizedLightBox(redLight.lightBox)) {
      return 'Khung đèn phải là [x1, y1, x2, y2] chuẩn hóa trong khoảng 0–1.'
    }
    const intervalError = validateIntervals(redLight.redLightIntervals, duration)
    if (intervalError) return intervalError
    if (redLight.mode === 'manual' &&
        requireComplete && redLight.redLightIntervals.length === 0) {
      return 'Chế độ Thủ công cần ít nhất một khoảng thời gian đèn đỏ.'
    }
  }

  if (draft.speedConfig.enabled &&
      (!Number.isFinite(draft.speedConfig.speedLimit) ||
        draft.speedConfig.speedLimit <= 0)) {
    return 'Giới hạn tốc độ phải là số hữu hạn lớn hơn 0 km/h.'
  }

  return null
}

export function buildRoiPayload(draft) {
  const payload = {}
  if (draft.ruleStates.lanes) {
    payload.lanes = draft.lanes.map((lane) => ({
      ...lane,
      polygon: lane.polygon.map((point) => [...point]),
      directionVector: lane.directionVector?.map((point) => [...point]) || [],
    }))
  }
  if (draft.ruleStates.redLight) {
    payload.stopLine = draft.stopLine.map((point) => [...point])
    payload.redLight = draft.redLight.mode === 'ai'
      ? {
        mode: 'ai',
        lightBox: draft.redLight.lightBox,
      }
      : {
        mode: 'manual',
        redLightIntervals: draft.redLight.redLightIntervals.map((interval) => [...interval]),
      }
  }
  payload.speedConfig = draft.speedConfig.enabled
    ? {
      enabled: true,
      speedLimit: draft.speedConfig.speedLimit,
    }
    : { enabled: false }
  return payload
}

export function roiPayloadToDraft(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { draft: null, warnings: [] }
  }
  const laneWarnings = []
  const lanes = Array.isArray(payload.lanes)
    ? payload.lanes.map((lane, index) => {
      if (lane && lane.directionVector === undefined) {
        laneWarnings.push(`Làn ${index + 1} không có directionVector; đã tạo gợi ý hướng từ hình dạng vùng.`)
        return {
          ...lane,
          directionVector: createDirectionVector(lane.polygon),
        }
      }
      return lane
    })
    : []
  const redLight = payload.redLight
  const draft = {
    ruleStates: {
      lanes: Array.isArray(payload.lanes) && payload.lanes.length > 0,
      redLight: Boolean(redLight),
    },
    lanes,
    stopLine: Array.isArray(payload.stopLine) ? payload.stopLine : [],
    redLight: {
      mode: redLight?.mode === 'manual' ? 'manual' : 'ai',
      lightBox: redLight?.mode === 'ai' ? redLight.lightBox ?? null : null,
      redLightIntervals: redLight?.mode === 'manual' &&
        Array.isArray(redLight.redLightIntervals)
        ? redLight.redLightIntervals
        : [],
    },
    speedConfig: {
      enabled: payload.speedConfig?.enabled === true,
      speedLimit: payload.speedConfig?.speedLimit ?? 40,
    },
  }
  return {
    draft,
    warnings: laneWarnings,
  }
}

export function validateRoiPayload(payload, width, height, duration) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return 'Cấu hình ROI V2 phải là một đối tượng.'
  }
  const allowedFields = new Set(['lanes', 'stopLine', 'redLight', 'speedConfig'])
  const unsupportedField = Object.keys(payload).find((field) => !allowedFields.has(field))
  if (unsupportedField) {
    return `Trường "${unsupportedField}" không thuộc cấu trúc ROI V2.`
  }
  if ((payload.lanes !== undefined && !Array.isArray(payload.lanes)) ||
      (payload.stopLine !== undefined && !Array.isArray(payload.stopLine))) {
    return 'lanes và stopLine phải là danh sách tọa độ.'
  }
  if (payload.redLight !== undefined &&
      (!payload.redLight || typeof payload.redLight !== 'object' ||
        Array.isArray(payload.redLight))) {
    return 'redLight phải là một đối tượng cấu hình.'
  }
  if (payload.redLight && !Array.isArray(payload.stopLine)) {
    return 'Cấu hình Vượt đèn đỏ cần stopLine dạng tọa độ pixel.'
  }
  if (payload.speedConfig === undefined ||
      !payload.speedConfig ||
      typeof payload.speedConfig !== 'object' ||
      Array.isArray(payload.speedConfig) ||
      typeof payload.speedConfig.enabled !== 'boolean') {
    return 'speedConfig.enabled phải là giá trị bật/tắt.'
  }
  if (payload.stopLine !== undefined && !payload.redLight) {
    return 'stopLine chỉ được dùng cùng với cấu hình redLight.'
  }
  if (payload.speedConfig) {
    const allowedSpeedFields = payload.speedConfig.enabled
      ? new Set(['enabled', 'speedLimit'])
      : new Set(['enabled'])
    const unsupportedSpeedField = Object.keys(payload.speedConfig).find((field) =>
      !allowedSpeedFields.has(field),
    )
    if (unsupportedSpeedField) {
      return `Trường speedConfig.${unsupportedSpeedField} không thuộc cấu trúc ROI V2.`
    }
  }
  if (payload.speedConfig?.enabled === true &&
      (!Number.isFinite(payload.speedConfig.speedLimit) ||
        payload.speedConfig.speedLimit <= 0)) {
    return 'speedConfig.speedLimit phải là số hữu hạn lớn hơn 0.'
  }
  if (payload.redLight) {
    const allowedRedLightFields = payload.redLight.mode === 'ai'
      ? new Set(['mode', 'lightBox'])
      : new Set(['mode', 'redLightIntervals'])
    if (!['ai', 'manual'].includes(payload.redLight.mode)) {
      return 'redLight.mode phải là "ai" hoặc "manual".'
    }
    const unsupportedRedLightField = Object.keys(payload.redLight).find((field) =>
      !allowedRedLightFields.has(field),
    )
    if (unsupportedRedLightField) {
      return `Trường redLight.${unsupportedRedLightField} không hợp lệ cho chế độ ${payload.redLight.mode}.`
    }
    if (payload.redLight.mode === 'ai' &&
        payload.redLight.lightBox !== null &&
        !isValidNormalizedLightBox(payload.redLight.lightBox)) {
      return 'redLight.lightBox phải là null hoặc [x1, y1, x2, y2] chuẩn hóa trong khoảng 0–1.'
    }
    if (payload.redLight.mode === 'manual') {
      const intervalError = validateIntervals(payload.redLight.redLightIntervals, duration)
      if (intervalError) return intervalError
    }
  }

  const { draft } = roiPayloadToDraft(payload)
  return validateRoiDraft(draft, width, height, duration)
}

export function migrateLegacyRoiConfig(legacy, width, height) {
  if (!legacy || typeof legacy !== 'object' || Array.isArray(legacy)) {
    return { draft: null, warnings: [], error: 'Cấu hình ROI cũ không hợp lệ.' }
  }
  const supportedFields = new Set(['stopLine', 'redLightIntervals', 'lanes', 'speedConfig'])
  const unsupportedField = Object.keys(legacy).find((field) => !supportedFields.has(field))
  if (unsupportedField) {
    return {
      draft: null,
      warnings: [],
      error: `Không thể chuyển đổi an toàn trường ROI cũ "${unsupportedField}".`,
    }
  }

  if ((legacy.lanes !== undefined && !Array.isArray(legacy.lanes)) ||
      (legacy.stopLine !== undefined && !Array.isArray(legacy.stopLine)) ||
      (legacy.redLightIntervals !== undefined && !Array.isArray(legacy.redLightIntervals))) {
    return { draft: null, warnings: [], error: 'Các trường hình học hoặc khoảng thời gian ROI cũ không đúng kiểu dữ liệu.' }
  }
  const oldSpeedConfig = legacy.speedConfig === undefined ? {} : legacy.speedConfig
  if (!oldSpeedConfig || typeof oldSpeedConfig !== 'object' || Array.isArray(oldSpeedConfig)) {
    return { draft: null, warnings: [], error: 'speedConfig cũ không phải là một đối tượng.' }
  }
  if (oldSpeedConfig.enabled !== undefined &&
      typeof oldSpeedConfig.enabled !== 'boolean') {
    return { draft: null, warnings: [], error: 'speedConfig.enabled cũ không phải là giá trị bật/tắt.' }
  }
  const supportedSpeedFields = new Set(['enabled', 'speedLimit', 'distanceMeters', 'measurementZone'])
  const unsupportedSpeedField = Object.keys(oldSpeedConfig).find((field) =>
    !supportedSpeedFields.has(field),
  )
  if (unsupportedSpeedField) {
    return {
      draft: null,
      warnings: [],
      error: `Không thể chuyển đổi an toàn trường speedConfig cũ "${unsupportedSpeedField}".`,
    }
  }

  const warnings = []
  const sourceLanes = Array.isArray(legacy.lanes) ? legacy.lanes : []
  const lanes = sourceLanes.map((lane, index) => {
    if (lane?.directionVector?.length) return lane
    warnings.push(`Làn ${index + 1} chưa có directionVector; đã tạo gợi ý hướng từ hình dạng vùng.`)
    return {
      ...lane,
      directionVector: createDirectionVector(lane?.polygon),
    }
  })

  const sourceIntervals = Array.isArray(legacy.redLightIntervals)
    ? legacy.redLightIntervals
    : []
  const redLightIntervals = []
  for (const [index, interval] of sourceIntervals.entries()) {
    if (Array.isArray(interval)) {
      redLightIntervals.push(interval)
      continue
    }
    if (!interval || typeof interval !== 'object' ||
        Object.keys(interval).some((field) => !['startSec', 'endSec'].includes(field))) {
      return {
        draft: null,
        warnings,
        error: `Khoảng đèn đỏ cũ ${index + 1} chứa dữ liệu không thể chuyển đổi an toàn.`,
      }
    }
    redLightIntervals.push([interval.startSec, interval.endSec])
  }
  const intervalError = validateIntervals(redLightIntervals)
  if (intervalError) {
    return { draft: null, warnings, error: intervalError }
  }

  if (oldSpeedConfig.measurementZone?.length || oldSpeedConfig.distanceMeters !== undefined) {
    warnings.push(
      'ROI V2 không dùng measurementZone hoặc distanceMeters; các trường này đã được bỏ. ' +
      'directionVector được giữ nguyên hoặc tạo gợi ý nếu thiếu.',
    )
  }

  const draft = {
    ruleStates: {
      lanes: lanes.length > 0,
      redLight: redLightIntervals.length > 0,
    },
    lanes,
    stopLine: Array.isArray(legacy.stopLine) ? legacy.stopLine : [],
    redLight: {
      mode: redLightIntervals.length > 0 ? 'manual' : 'ai',
      lightBox: null,
      redLightIntervals,
    },
    speedConfig: {
      enabled: oldSpeedConfig.enabled === true,
      speedLimit: oldSpeedConfig.speedLimit ?? 40,
    },
  }

  return {
    draft,
    warnings,
    error: validateRoiDraft({
      ...draft,
      ruleStates: { lanes: true, redLight: true },
    }, width, height),
  }
}
