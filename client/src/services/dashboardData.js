import { collectPages } from './violationPages.js'
import { vehicleCode, vehicleLabels, violationLabels } from '../utils/violation.js'

function readList(data, key, label, valid) {
  const rows = Array.isArray(data) ? data : data?.[key]
  if (data?.success === false || !Array.isArray(rows)) {
    throw new Error(`Dữ liệu chưa đầy đủ. Danh sách ${label} không đúng định dạng.`)
  }

  const items = rows.filter(row =>
    row !== null && typeof row === 'object' && !Array.isArray(row) && valid(row),
  )
  if (rows.length && !items.length) {
    throw new Error(`Dữ liệu chưa đầy đủ. Không có bản ghi ${label} hợp lệ để hiển thị.`)
  }
  return { items, skipped: rows.length - items.length }
}

export function readSessions(data) {
  return readList(data, 'sessions', 'video', row =>
    typeof row._id === 'string' && /^[\w-]+$/.test(row._id),
  )
}

export function readDashboardViolations(data) {
  return readList(data, 'violations', 'vi phạm', row =>
    typeof row.violationType === 'string' && Object.hasOwn(violationLabels, row.violationType) &&
    (row.vehicleType == null || typeof row.vehicleType === 'string'),
  )
}

export function violationCounts(rows) {
  const counts = { __proto__: null, RED_LIGHT: 0, WRONG_LANE: 0, WRONG_WAY: 0, SPEEDING: 0 }
  for (const row of rows) {
    if (Object.hasOwn(counts, row.violationType)) counts[row.violationType]++
  }
  return counts
}

export function vehicleDistribution(violations) {
  const groups = { ...vehicleLabels, unknown: 'Chưa xác định' }
  const counts = new Map()
  for (const row of violations) {
    const code = vehicleCode(row.vehicleType)
    const type = Object.hasOwn(vehicleLabels, code) ? code : 'unknown'
    counts.set(type, (counts.get(type) ?? 0) + 1)
  }
  return Object.entries(groups).map(([type, name]) => ({
    type, name, value: counts.get(type) ?? 0,
  })).filter(group => group.value > 0)
}

export function loadDashboardRows(request, key, signal) {
  return collectPages(request, key, signal)
}
