import { publicOrigin } from '../api/apiConfig.js'
import { bundleIssue, bundleTotal, normalizedPlate, normalizeViolation } from './violation.js'
import { amountInVietnamese } from './amountInVietnamese.js'

// Quy ước tạm thời cho PATCH và GET report. Chờ đối chiếu hợp đồng Backend V2.
const statusLabels = { VERIFIED: 'Đã duyệt', REJECTED: 'Đã từ chối', PENDING: 'Chờ duyệt' }

export function reviewLabel(status) {
  return Object.hasOwn(statusLabels, status) ? statusLabels[status] : status || 'Chưa có trạng thái'
}

function clean(value) {
  return typeof value === 'string' ? value.trim() : ''
}

export { normalizedPlate }

export function reviewPayload(draft, reviewStatus) {
  const licensePlate = normalizedPlate(draft)
  if (!['VERIFIED', 'REJECTED'].includes(reviewStatus)) throw new Error('Thao tác không hợp lệ.')
  if (!licensePlate && (reviewStatus === 'VERIFIED' || clean(draft))) {
    throw new Error('Hãy kiểm tra lại biển số. Không thể duyệt khi chưa rõ biển.')
  }
  return { licensePlate, reviewStatus }
}

export function reviewConfirmed(response, item, payload) {
  if (!response || response.success === false) return false
  const saved = response.violation ?? response
  if (!saved || typeof saved !== 'object') return false
  if (saved._id != null && String(saved._id) !== item.id) return false
  if (saved.sessionId != null && String(saved.sessionId) !== item.sessionId) return false
  if ('licensePlate' in saved && normalizedPlate(saved.licensePlate) !== payload.licensePlate) return false
  return saved.reviewStatus ? saved.reviewStatus === payload.reviewStatus : response.success === true
}

export function requestMessage(error, action) {
  const status = error.response?.status
  if (status === 403) return 'Tài khoản không có quyền thực hiện thao tác này.'
  if ([404, 405, 501].includes(status)) return `${action} chưa được hỗ trợ hoặc biên bản không còn tồn tại.`
  if (status === 409) return 'Biên bản đã thay đổi. Hãy mở lại dữ liệu mới nhất để đối chiếu.'
  if (status === 400 || status === 422) return 'Máy chủ không chấp nhận dữ liệu. Hãy kiểm tra thông tin biên bản.'
  return `Không thể ${action.toLowerCase()}. Vui lòng thử lại.`
}

export function lookupLink(plate, base) {
  const value = normalizedPlate(plate)
  if (!value) return null
  const path = '/tra-cuu?' + new URLSearchParams({ plate: value })
  const origin = publicOrigin(base)
  return origin ? new URL(path, origin).href : path
}

function reportData(source, violations) {
  const total = source.grouped ? source.totalFineAmount : bundleTotal(source.totalFineAmount, violations)
  return {
    ...source,
    violations,
    totalFineAmount: total,
    totalFineInWords: clean(source.totalFineInWords) || amountInVietnamese(total),
    incomplete: total === null || !source.plate || !source.sessionId || !source.vehicleType ||
      !source.trackId || !(source.roadName || source.sessionTitle) || source.violationCount == null ||
      violations.some(row => row.fineAmount === null || !row.legalBasis || !row.occurredAt ||
        !row.cropImageUrl || !row.fullImageUrl || row.timestampInVideo === null),
  }
}

export function groupReport(group) {
  if (!group?.sessionId || !Array.isArray(group.violations) || group.violations.length < 2) throw new Error('Thiếu dữ liệu nhóm.')
  const issue = bundleIssue(group)
  if (group.issue) throw new Error(group.issue)
  return reportData({ ...group, grouped: true, verified: !issue }, group.violations)
}

// Chỉ _id của bản ghi vi phạm và violationId là bằng chứng định danh.
function violationIdentity(response, report, root, rows, item) {
  const expected = item.id
  let found = false
  let session = item.sessionId
  let track = item.trackId
  function checkId(value) {
    if (value == null) return
    const id = Number.isSafeInteger(value) ? String(value) : clean(value)
    if (!id || id !== expected) throw new Error('Mã vi phạm không khớp.')
    found = true
  }
  function checkContext(value, previous) {
    if (value == null) return previous
    const code = Number.isSafeInteger(value) ? String(value) : clean(value)
    if (!code || (previous && code !== previous)) throw new Error('Sai phiên hoặc phương tiện.')
    return code
  }
  for (const source of new Set([response, report, root, ...rows])) {
    if (!source || typeof source !== 'object' || Array.isArray(source) || source.success === false) {
      throw new Error('Thiếu dữ liệu báo cáo.')
    }
    checkId(source.violationId)
    session = checkContext(source.sessionId, session)
    track = checkContext(source.trackId, track)
  }
  if (root !== report || root.violationType) checkId(root._id)
  for (const row of rows) {
    if (row !== root) checkId(row._id)
  }
  return found
}

export function singleReport(response, item) {
  const report = response?.report ?? response
  const root = report?.violation ?? report
  const rows = report?.violations ?? [root]
  if (!item?.id || !root || !Array.isArray(rows) || !rows.length ||
      (root !== report && root.violations != null) || (response !== report && response.violations != null)) {
    throw new Error('Dữ liệu báo cáo không hợp lệ.')
  }
  const identified = violationIdentity(response, report, root, rows, item)
  const verified = identified && (!report.violations || rows.every(row => row._id != null || row.violationId != null))
  if (!identified || (!verified && rows.length === 1)) {
    if (!root.violationType && !rows[0]?.violationType) throw new Error('Thiếu vi phạm.')
    return { verified: false, incomplete: true, totalFineAmount: null, totalFineInWords: null }
  }
  const oneEvent = rows.length === 1
  const common = normalizeViolation({
    ...(oneEvent ? rows[0] : {}),
    ...root,
    violationType: root.violationType ?? rows[0]?.violationType,
  })
  const violations = rows.map(row => {
    const event = normalizeViolation(row)
    // Không nhân bản ảnh hoặc căn cứ chung sang từng hành vi khi có nhiều lỗi.
    if (!oneEvent) return event
    return {
      ...event,
      legalBasis: event.legalBasis || clean(report.legalBasis),
      occurredAt: event.occurredAt || clean(root.occurredAt),
      fullImageUrl: event.fullImageUrl || clean(root.fullImageUrl),
      cropImageUrl: event.cropImageUrl || clean(root.cropImageUrl),
    }
  })
  return reportData({
    ...common,
    verified,
    reportCode: clean(report.reportCode),
    roadName: clean(report.roadName),
    sessionTitle: clean(report.sessionTitle) || common.sessionTitle || item.sessionTitle,
    sessionId: common.sessionId || item.sessionId,
    vehicleType: common.vehicleType || item.vehicleType,
    trackId: common.trackId || item.trackId,
    totalFineAmount: report.totalFineAmount,
    totalFineInWords: report.totalFineInWords,
    grouped: false,
  }, violations)
}
