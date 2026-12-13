import { loadHistoryPages } from './violationPages.js'
import { readNonNegativeInteger, vehicleCode, vehicleLabels, violationLabels } from '../utils/violation.js'

// Hợp đồng V2 dự kiến. GET trả mảng hoặc { fineRules, ...pagination }. PUT chỉ gửi bốn trường dưới đây.
export const moneyFields = ['minFine', 'defaultFine', 'maxFine']
export const ruleLabels = {
  minFine: 'Tối thiểu',
  defaultFine: 'Mặc định',
  maxFine: 'Tối đa',
  decreeClause: 'Căn cứ pháp lý',
}

export function typeName(labels, code) {
  return Object.hasOwn(labels, code) ? labels[code] : code || 'Chưa xác định'
}

export function draftFor(rule) {
  return {
    minFine: String(rule.minFine ?? ''),
    defaultFine: String(rule.defaultFine ?? ''),
    maxFine: String(rule.maxFine ?? ''),
    decreeClause: rule.decreeClause,
  }
}

export function checkDraft(draft, rule) {
  const errors = {}
  const payload = {}
  for (const field of moneyFields) {
    payload[field] = readNonNegativeInteger(draft[field])
    if (payload[field] === null) errors[field] = 'Nhập số nguyên từ 0 đến 9.007.199.254.740.991.'
  }
  const { minFine, maxFine, defaultFine } = payload
  if (minFine !== null && maxFine !== null && minFine > maxFine) {
    errors.minFine = 'Mức tối thiểu vượt mức tối đa.'
    errors.maxFine = 'Mức tối đa thấp hơn mức tối thiểu.'
  } else if (defaultFine !== null) {
    if (minFine !== null && defaultFine < minFine) errors.defaultFine = 'Mức mặc định thấp hơn mức tối thiểu.'
    if (maxFine !== null && defaultFine > maxFine) errors.defaultFine = 'Mức mặc định vượt mức tối đa.'
  }
  // Chưa có quy định bắt buộc nhập căn cứ. Không điền nội dung thay cho người dùng.
  payload.decreeClause = draft.decreeClause
  const changed = Object.keys(payload).filter(key => payload[key] !== rule[key])
  const original = draftFor(rule)
  const dirty = Object.keys(original).some(key => draft[key] !== original[key])
  return { errors, changed, dirty, payload: Object.keys(errors).length ? null : payload }
}

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function ruleId(raw) {
  const value = raw?._id ?? raw?.id
  const id = Number.isSafeInteger(value) ? String(value) : text(value)
  return id === '.' || id === '..' ? '' : id
}

// Chỉ dấu quyền là giả định. Máy chủ phải kiểm tra lại quyền trên mọi PUT.
function readOnly(raw) {
  return raw?.readOnly === true || raw?.canEdit === false || raw?.canUpdate === false ||
    raw?.permissions?.canUpdate === false
}

function normalizeRule(raw) {
  const vehicle = text(raw?.vehicleType)
  const rule = {
    id: ruleId(raw),
    violationType: text(raw?.violationType),
    vehicleType: vehicleCode(vehicle),
    minFine: readNonNegativeInteger(raw?.minFine),
    maxFine: readNonNegativeInteger(raw?.maxFine),
    defaultFine: readNonNegativeInteger(raw?.defaultFine),
    decreeClause: typeof raw?.decreeClause === 'string' ? raw.decreeClause.replace(/\r\n?/g, '\n') : '',
    readOnly: readOnly(raw),
  }
  if (raw?.decreeClause != null && typeof raw.decreeClause !== 'string') {
    rule.blocked = 'Căn cứ pháp lý chưa đúng định dạng'
  }
  rule.invalid = !checkDraft(draftFor(rule), rule).payload
  return rule
}

export async function loadFineRules(request, signal) {
  let locked = false
  const raw = await loadHistoryPages(async params => {
    const result = await request(params, signal)
    if (!result || typeof result !== 'object' || result.success === false) throw new Error('Không có dữ liệu quy tắc hợp lệ.')
    if (Array.isArray(result)) return result
    locked ||= readOnly(result)
    return { ...result, fineRules: result.fineRules ?? result.rules }
  }, 'fineRules', null, signal)

  const rules = raw.map(normalizeRule)
  const seen = new Set()
  const repeated = new Set()
  for (const rule of rules) {
    if (seen.has(rule.id)) repeated.add(rule.id)
    seen.add(rule.id)
  }
  for (const rule of rules) {
    if (!rule.id || repeated.has(rule.id)) {
      rule.blocked = 'Thiếu mã quy tắc duy nhất'
      rule.id = ''
    } else if (!rule.vehicleType || !rule.violationType) rule.blocked = 'Thiếu loại xe hoặc loại vi phạm'
    else if (locked || rule.readOnly) rule.blocked = 'Chỉ đọc'
  }
  return { rules, readOnly: locked }
}

export function ruleMatrix(rules, violation, vehicle) {
  const groups = new Map()
  const vehicles = new Set()
  let complete = rules.length > 0
  for (const rule of rules) {
    if (!rule.violationType || !rule.vehicleType || !rule.id) complete = false
    if (!groups.has(rule.violationType)) groups.set(rule.violationType, [])
    if (rule.vehicleType) vehicles.add(rule.vehicleType)
    if ((!violation || rule.violationType === violation) && (!vehicle || rule.vehicleType === vehicle)) {
      groups.get(rule.violationType).push(rule)
    }
  }
  const visible = []
  let offset = 0
  for (const [code, rows] of groups) {
    if (rows.length) visible.push({ code, rows, offset })
    offset += rows.length
  }
  const codes = [...groups.keys()].filter(Boolean)
  return {
    groups: visible,
    violations: codes.map(value => ({ value, label: typeName(violationLabels, value) })),
    vehicles: [...vehicles].map(value => ({ value, label: typeName(vehicleLabels, value) })),
    totals: complete ? [rules.length, groups.size, vehicles.size] : null,
  }
}

export async function saveFineRule(rule, draft, list, update, request, signal) {
  const { payload, changed } = checkDraft(draft, rule)
  if (rule.blocked || !rule.id || list.readOnly || !payload || !changed.length ||
      typeof payload.decreeClause !== 'string') throw new Error('Không thể sửa quy tắc này.')
  const response = await update(rule.id, payload)
  const saved = response?.fineRule ?? response?.rule ?? response
  const mismatch = new Error('Chưa xác nhận được quy tắc đã lưu.')
  if (response?.success === false || saved?.success === false) throw mismatch
  const returned = normalizeRule(saved)
  if ((returned.id && returned.id !== rule.id) ||
      (returned.vehicleType && returned.vehicleType !== rule.vehicleType) ||
      (returned.violationType && returned.violationType !== rule.violationType)) throw mismatch

  function matches(row) {
    return row?.id === rule.id && row.vehicleType === rule.vehicleType &&
      row.violationType === rule.violationType &&
      Object.keys(payload).every(key => row[key] === payload[key])
  }

  if (!returned.blocked && matches(returned) && Object.hasOwn(saved, 'decreeClause')) {
    if (returned.readOnly || readOnly(response)) returned.blocked = 'Chỉ đọc'
    return { ...list, rules: list.rules.map(row => row.id === rule.id ? returned : row) }
  }

  // Nếu PUT chỉ xác nhận thao tác hoặc không trả nội dung, đối chiếu lại qua GET.
  if (response && response.success !== true && !returned.id) throw mismatch
  const refreshed = await loadFineRules(request, signal)
  const rows = refreshed.rules.filter(row => row.id === rule.id)
  if (rows.length !== 1 || !matches(rows[0])) throw mismatch
  return refreshed
}
