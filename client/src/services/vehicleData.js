import { loadHistoryPages } from './violationPages.js'
import { plateKey, normalizedPlate, vehicleCode, normalizeViolation, readNonNegativeInteger, vehicleLabels } from '../utils/violation.js'
import { eventTime } from '../utils/eventTime.js'

// Hợp đồng dự kiến của /vehicles và /vehicles/:plate, chờ Backend V2 xác nhận.
// Chỉ dùng lastViolationAt và occurredAt cho thời gian thực, không dùng createdAt hay giây trong video.
export { plateKey }

function vehicleFields(raw) {
  const type = vehicleCode(raw?.vehicleType)
  return {
    plate: normalizedPlate(raw?.licensePlate),
    type: Object.hasOwn(vehicleLabels, type) ? type : null,
    count: readNonNegativeInteger(raw?.violationCount),
    fine: readNonNegativeInteger(raw?.totalFineAmount),
    last: eventTime(raw?.lastViolationAt),
  }
}

function sum(rows, key) {
  let total = 0
  for (const row of rows) {
    if (row[key] === null) return null
    total += row[key]
  }
  return readNonNegativeInteger(total)
}

function pageData(data) {
  if (!data || data.success === false) throw new Error('Không có dữ liệu phương tiện hợp lệ.')
  return data
}

export async function loadVehicles(request, signal) {
  const data = await loadHistoryPages(
    request, 'vehicles', null, signal, row => plateKey(normalizedPlate(row?.licensePlate)),
  )
  const all = data.map(vehicleFields)
  const rows = all.filter(row => row.count >= 2).sort((a, b) => b.count - a.count)
  const incomplete = all.some(row => row.count === null)
  const unique = new Set(rows.map(row => plateKey(row.plate)))
  // Không gom các dòng chưa rõ biển, cũng không tuyên bố tổng khi chưa xác định được số xe.
  const totals = !incomplete && rows.length && !unique.has('') && unique.size === rows.length
    ? { vehicles: rows.length, violations: sum(rows, 'count'), fine: sum(rows, 'fine') }
    : null
  return { rows, totals, incomplete }
}

export async function loadVehicleHistory(request, plate, signal) {
  if (!normalizedPlate(plate)) throw new Error('Thiếu biển số.')
  let summary
  const events = await loadHistoryPages(async params => {
    const response = pageData(await request(plate, params, signal))
    const vehicle = response.vehicle ?? response
    if (vehicle.success === false) throw new Error('Chưa có thông tin phương tiện hợp lệ.')
    const fields = vehicleFields(vehicle)
    if (vehicle.licensePlate != null && plateKey(fields.plate) !== plateKey(plate)) {
      throw new Error('Biển số trả về không khớp.')
    }
    summary ??= {
      ...('vehicleType' in vehicle && { type: fields.type }),
      ...('violationCount' in vehicle && { count: fields.count }),
      ...('totalFineAmount' in vehicle && { fine: fields.fine }),
      ...('lastViolationAt' in vehicle && { last: fields.last }),
    }
    if (Array.isArray(response) || response.violations) return response
    return pageData({ ...vehicle, ...response })
  }, 'violations', null, signal)

  const history = events.map(raw => {
    const event = normalizeViolation(raw)
    if (event.plate && plateKey(event.plate) !== plateKey(plate)) {
      throw new Error('Lịch sử chứa biển số không khớp.')
    }
    return { ...event, time: eventTime(event.occurredAt) }
  })
  const ordered = history.length > 0 && history.every(item => item.time?.epoch != null)
  if (ordered) history.sort((a, b) => b.time.epoch - a.time.epoch)
  return { summary, history, ordered }
}
