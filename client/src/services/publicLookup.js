import { webUrl } from '../api/apiConfig.js'
import { readNonNegativeInteger, normalizedPlate, vehicleCode, vehicleLabels, violationLabels } from '../utils/violation.js'
import { eventTime } from '../utils/eventTime.js'

// Hợp đồng công khai dự kiến, chờ xác nhận của Backend V2.
// Giữ dấu trên biển khi truy vấn, bỏ qua dấu khi đối chiếu phản hồi.
export const plateLimit = 24

function keyOf(plate) {
  return plate.replace(/[.-]/g, '')
}

export function lookupPlate(value) {
  if (typeof value !== 'string' || value.length > plateLimit) return null
  const plate = normalizedPlate(value)
  if (!plate || plate.length > plateLimit || keyOf(plate) === 'UNKNOWN') return null
  return /^[\p{L}\p{N}.-]+$/u.test(plate) ? plate : null
}

const processing = {
  UNPROCESSED: 'Chưa xử lý',
  IN_PROGRESS: 'Đang xử lý',
  PROCESSED: 'Đã xử lý',
  PAID: 'Đã nộp phạt',
  UNPAID: 'Chưa nộp phạt',
}

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function vehicleName(value) {
  const code = vehicleCode(value)
  return Object.hasOwn(vehicleLabels, code) ? vehicleLabels[code] : null
}

function dateLabel(value) {
  return eventTime(value, true)?.label ?? null
}

// Chỉ nhận URL tuyệt đối do máy chủ cấp trong vùng ảnh công khai.
// Không chuyển đổi URL lưu trữ nội bộ, URL có thông tin xác thực hay URL bên thứ ba.
function publicPhoto(value, apiBase) {
  const url = webUrl(value)
  const base = webUrl(apiBase)
  if (!url || !base || url.origin !== base.origin || url.search || url.hash) return null
  const prefix = base.pathname.replace(/\/$/, '') + '/public/'
  if (!url.pathname.startsWith(prefix) || /%(?:2f|5c|25|0[0-9a-f]|1[0-9a-f]|7f)/i.test(url.pathname)) return null
  return url.href
}

function samePlate(value, requested) {
  const plate = lookupPlate(value)
  return plate && keyOf(plate) === keyOf(requested)
}

function publicRecord(row, plate, vehicle, apiBase) {
  if (row?.isPublic !== true || (row.licensePlate != null && !samePlate(row.licensePlate, plate))) return null
  const type = text(row.violationType)
  if (!Object.hasOwn(violationLabels, type)) return null
  const status = text(row.processingStatus)
  return {
    type,
    title: violationLabels[type],
    vehicle: vehicleName(row.vehicleType) ?? vehicle,
    occurred: dateLabel(row.occurredAt),
    location: text(row.location) || text(row.roadName),
    fine: readNonNegativeInteger(row.fineAmount),
    basis: text(row.legalBasis),
    status: Object.hasOwn(processing, status) ? processing[status] : null,
    photo: publicPhoto(row.publicImageUrl, apiBase),
  }
}

export function publicLookupResult(data, requested, apiBase) {
  const plate = lookupPlate(requested)
  if (data?.isPublic === false) return { state: 'restricted' }
  if (!plate || data?.success === false || !Array.isArray(data?.violations) ||
      !samePlate(data.licensePlate, plate)) return { state: 'invalid' }

  const vehicle = vehicleName(data.vehicleType)
  const records = data.violations.map(row => publicRecord(row, plate, vehicle, apiBase)).filter(Boolean)
  // Không hiển thị thông tin tổng hợp của hồ sơ chưa được phép công khai.
  if (records.length !== data.violations.length) return { state: 'invalid' }
  const count = readNonNegativeInteger(data.unresolvedCount)
  const amount = readNonNegativeInteger(data.unresolvedFineAmount)
  // Quy ước V2 tạm thời. Không dùng trạng thái hậu kiểm để kết luận đã nộp phạt.
  const hasDebt = data.violations.some(row => text(row.processingStatus) === 'UNPAID')
  if (count === 0 && hasDebt) return { state: 'conflict' }
  const more = [data, data.pagination].some(meta => meta && (
    meta.hasMore || meta.hasNext || meta.hasNextPage || meta.nextCursor || meta.nextPage ||
    meta.total > records.length || meta.totalPages > 1
  ))
  if (count === 0 && (amount > 0 || data.violations.some(row => text(row.processingStatus) === 'UNPROCESSED'))) {
    return { state: 'invalid' }
  }
  if (count === 0 && more) return { state: 'partial' }
  if (!records.length && count !== 0) {
    if (count > 0 || amount > 0 || data.unresolvedCount != null || more) {
      return { state: 'invalid' }
    }
    return { state: 'empty', plate }
  }
  return { state: 'ready', plate, vehicle, count, amount, updated: dateLabel(data.updatedAt), records }
}

export function lookupFailure(error) {
  const status = error.response?.status
  if (status === 400 || status === 422) return 'rejected'
  if ([401, 403].includes(status)) return 'restricted'
  if ([404, 405, 501].includes(status)) return 'unsupported'
  if (status === 429) return 'limited'
  return status ? 'failed' : 'offline'
}
