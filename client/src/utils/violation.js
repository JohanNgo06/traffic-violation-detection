const vndFormatter = new Intl.NumberFormat('vi-VN')

export function readNonNegativeInteger(value) {
  const number = typeof value === 'string' && /^\d+$/.test(value.trim())
    ? Number(value)
    : value

  return Number.isSafeInteger(number) && number >= 0 ? number : null
}

export function formatVnd(value) {
  const amount = readNonNegativeInteger(value)
  return amount === null ? null : `${vndFormatter.format(amount)}đ`
}

export const vehicleLabels = {
  __proto__: null,
  motorbike: 'Xe máy',
  car: 'Ô tô',
  truck: 'Xe tải',
  bus: 'Xe buýt',
}

export const violationLabels = {
  __proto__: null,
  RED_LIGHT: 'Vượt đèn đỏ',
  WRONG_LANE: 'Đi sai làn',
  WRONG_WAY: 'Đi ngược chiều',
  SPEEDING: 'Chạy quá tốc độ',
}

export const violationTones = {
  __proto__: null,
  RED_LIGHT: 'red',
  WRONG_LANE: 'orange',
  WRONG_WAY: 'purple',
  SPEEDING: 'yellow',
}

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function identifier(value) {
  return Number.isSafeInteger(value) ? String(value) : text(value)
}

// Các trường V2 dự kiến dùng chung cho Socket.IO và lịch sử vi phạm.
function violationFields(item) {
  const plate = text(item.licensePlate)
  return {
    plate: plate && plate.toUpperCase() !== 'UNKNOWN' ? plate : null,
    fineAmount: readNonNegativeInteger(item.fineAmount),
    violationCount: readNonNegativeInteger(item.violationCount),
    reviewStatus: text(item.reviewStatus),
  }
}

export function getViolationDetails(item) {
  const { plate, fineAmount, violationCount } = violationFields(item)
  return {
    plate,
    fine: formatVnd(fineAmount),
    repeatCount: violationCount >= 2 ? violationCount : null,
  }
}

// Socket.IO có thể mang thêm dữ liệu nội bộ. Chỉ giữ trường cần cho thẻ và khóa chống trùng.
export function monitorEvent(item) {
  const scalar = value => typeof value === 'string' || Number.isFinite(value) ? value : null
  return {
    sessionId: item.sessionId,
    trackId: scalar(item.trackId),
    violationType: text(item.violationType),
    vehicleType: text(item.vehicleType),
    timestampInVideo: scalar(item.timestampInVideo),
    licensePlate: text(item.licensePlate),
    fineAmount: scalar(item.fineAmount),
    violationCount: scalar(item.violationCount),
    cropImageUrl: text(item.cropImageUrl),
    recordedSpeed: scalar(item.recordedSpeed),
    speedLimit: scalar(item.speedLimit),
  }
}

export function videoSeconds(value) {
  const number = /^\d+(\.\d+)?$/.test(text(value)) ? Number(value) : value
  return Number.isFinite(number) && number >= 0 ? number : null
}

export function vehicleCode(type) {
  const code = text(type)
  return code === 'motorcycle' ? 'motorbike' : code
}

export function normalizeViolation(item) {
  if (!text(item?.violationType)) throw new Error('Thiếu loại vi phạm.')
  return {
    ...violationFields(item),
    id: identifier(item._id),
    sessionId: identifier(item.sessionId),
    trackId: identifier(item.trackId),
    vehicleType: vehicleCode(item.vehicleType),
    violationType: text(item.violationType),
    timestampInVideo: videoSeconds(item.timestampInVideo),
    sessionTitle: text(item.sessionTitle),
    plateImageUrl: text(item.plateImageUrl),
    occurredAt: text(item.occurredAt),
    legalBasis: text(item.legalBasis),
    fullImageUrl: text(item.fullImageUrl),
    cropImageUrl: text(item.cropImageUrl),
  }
}

export function bundleTotal(value, violations) {
  if (value != null) return readNonNegativeInteger(value)
  if (violations.some(item => item.fineAmount === null)) return null
  return readNonNegativeInteger(violations.reduce((sum, item) => sum + item.fineAmount, 0))
}

export function normalizedPlate(value) {
  const plate = text(value).replace(/\s+/g, '').toUpperCase()
  return plate && plate !== 'UNKNOWN' && /[\p{L}\p{N}]/u.test(plate) ? plate : null
}

export function plateKey(value) {
  const key = text(value).toUpperCase().replace(/[\s.-]/g, '')
  return key === 'UNKNOWN' || !/[\p{L}\p{N}]/u.test(key) ? '' : key
}

function conflict(reason) {
  return 'Dữ liệu nhóm không nhất quán. ' + reason
}

function unverified(reason) {
  return 'Chưa thể xác minh nhóm. ' + reason
}

// Các khóa do Backend cấp mới xác định lượt xe. Biển số chỉ dùng để đối chiếu.
function identityConflict(group) {
  const members = group.violations
  const plates = new Set([group.plate, ...members.map(item => item.plate)].map(plateKey).filter(Boolean))
  if (plates.size > 1) return conflict('Các biển số không khớp.')
  const ids = new Set()
  for (const row of members) {
    if (row.id && ids.has(row.id)) return conflict('Mã vi phạm bị lặp.')
    if (row.id) ids.add(row.id)
    if (row.sessionId && row.sessionId !== group.sessionId) return conflict('Các mã phiên không khớp.')
    if (row.trackId && group.trackId && row.trackId !== group.trackId) return unverified('Track ID khác nhau.')
  }
  return ''
}

function missingIdentity(group) {
  const members = group.violations
  if (!group.bundleId || members.some(row => !row.id)) return unverified('Thiếu mã nhóm hoặc mã vi phạm.')
  if (!group.sessionId || members.some(row => !row.sessionId)) return unverified('Thiếu mã phiên.')
  if (members.some(row => !plateKey(row.plate))) return unverified('Thiếu biển số để đối chiếu.')
  return ''
}

export function bundleIssue(group) {
  if (group?.issue) return group.issue
  if (!Array.isArray(group?.violations) || group.violations.length < 2) return unverified('Thiếu lỗi thành phần.')
  const identity = identityConflict(group) || missingIdentity(group)
  if (identity) return identity
  const sum = bundleTotal(null, group.violations)
  if (sum !== null && group.totalFineAmount != null && group.totalFineAmount !== sum) {
    return unverified('Tổng của máy chủ khác tổng các lỗi. Cần xác nhận cách tính.')
  }
  return ''
}

export function normalizeBundle(group) {
  if (!Array.isArray(group?.violations) || group.violations.length < 2) {
    throw new Error(unverified('Nhóm chưa có đủ chi tiết vi phạm.'))
  }
  const violations = group.violations.map(raw => normalizeViolation({
    ...raw,
    sessionTitle: raw?.sessionTitle ?? group.sessionTitle,
  }))
  const first = violations[0]
  const sessionId = identifier(group.sessionId) || first.sessionId
  const trackId = identifier(group.trackId) || first.trackId
  if (violations.some(item => item.sessionId && item.sessionId !== sessionId)) {
    throw new Error(conflict('Các mã phiên không khớp.'))
  }
  if (violations.some(item => item.trackId && trackId && item.trackId !== trackId)) {
    throw new Error(unverified('Track ID khác nhau.'))
  }
  const bundleId = identifier(group.bundleId) || identifier(group._id)
  const bundle = {
    bundleId, sessionId, trackId, violations,
    sessionTitle: text(group.sessionTitle) || first.sessionTitle,
    roadName: text(group.roadName),
    violationCount: readNonNegativeInteger(group.violationCount),
    totalFineInWords: text(group.totalFineInWords),
    plate: group.licensePlate == null ? first.plate : violationFields(group).plate,
    vehicleType: vehicleCode(group.vehicleType) || first.vehicleType,
    cropImageUrl: text(group.cropImageUrl) || violations.find(item => item.cropImageUrl)?.cropImageUrl,
    totalFineAmount: null,
    calculatedTotal: group.totalFineAmount == null,
  }
  if ((group._id != null && identifier(group._id) !== bundleId) ||
      group.violations.some(row => row.bundleId != null && identifier(row.bundleId) !== bundleId)) {
    bundle.issue = conflict('Mã nhóm không khớp.')
  } else if (group.violations.some(row => row.violationId != null && identifier(row.violationId) !== identifier(row._id))) {
    bundle.issue = conflict('Mã vi phạm không khớp.')
  }
  const reason = bundle.issue || identityConflict(bundle)
  if (reason) {
    return { ...bundle, plate: null, cropImageUrl: '', totalFineInWords: '', issue: reason }
  }
  bundle.totalFineAmount = bundleTotal(group.totalFineAmount, violations)
  if (group.totalFineAmount != null && bundle.totalFineAmount === null) {
    bundle.issue = unverified('Tổng tiền của máy chủ không hợp lệ.')
  } else if (!missingIdentity(bundle)) {
    const issue = bundleIssue(bundle)
    if (issue) return { ...bundle, issue, totalFineAmount: null, totalFineInWords: '' }
  }
  return bundle
}

// Cô lập nhóm lỗi để vẫn xem được từng bản ghi độc lập có dữ liệu hợp lệ.
export function readBundle(raw) {
  let group
  try {
    group = normalizeBundle(raw)
  } catch (error) {
    const members = Array.isArray(raw?.violations) ? raw.violations : []
    group = {
      bundleId: identifier(raw?.bundleId) || identifier(raw?._id),
      sessionId: identifier(raw?.sessionId) || identifier(members[0]?.sessionId),
      trackId: identifier(raw?.trackId),
      violations: members.filter(row => text(row?.violationType)).map(normalizeViolation),
      issue: error.message,
    }
  }
  const issue = bundleIssue(group)
  if (!issue) return group
  return {
    ...group, issue, cropImageUrl: '', totalFineAmount: null, totalFineInWords: '',
    plate: violationFields(raw ?? {}).plate,
  }
}

export function inHistorySession(item, sessionId) {
  if (!sessionId || item.sessionId === sessionId) return true
  // Giữ cảnh báo nếu nhóm thiếu mã phiên hoặc có lỗi thuộc phiên đang lọc.
  return Boolean(item.issue && (!item.sessionId || item.violations.some(row => row.sessionId === sessionId)))
}

export function filterHistory(items, { sessionId, search, vehicleType, violationType }) {
  const query = search.trim().toLowerCase()
  const plateQuery = query.replace(/[.\s-]/g, '')
  return items.filter(item => {
    if (!inHistorySession(item, sessionId)) return false
    const members = item.violations ?? [item]
    if (vehicleType && item.vehicleType !== vehicleType &&
        !(item.issue && members.some(row => row.vehicleType === vehicleType))) return false
    if (violationType && !members.some(row => row.violationType === violationType)) return false
    if (!query) return true
    if (item.issue && plateQuery && members.some(row => plateKey(row.plate).includes(plateQuery.toUpperCase()))) return true
    if (plateQuery && item.plate?.toLowerCase().replace(/[.\s-]/g, '').includes(plateQuery)) return true
    return [
      item.plate ?? 'Chưa rõ biển', item.trackId, item.sessionId, item.sessionTitle,
      vehicleLabels[item.vehicleType], ...members.map(row => violationLabels[row.violationType]),
    ].some(value => typeof value === 'string' && value.toLowerCase().includes(query))
  })
}
