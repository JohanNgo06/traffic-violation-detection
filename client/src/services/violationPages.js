const maxPages = 50

function incomplete() {
  throw new Error('Dữ liệu chưa đầy đủ. Chưa thể xác nhận tổng số bản ghi để thống kê.')
}

// Chỉ tiếp tục nếu máy chủ xác nhận phân trang theo số, bắt đầu từ trang 1.
function pageInfo(data, page, size, allowFlags) {
  const meta = data.pagination ?? data
  if (data.pagination !== undefined && (!data.pagination || typeof meta !== 'object' || Array.isArray(meta))) incomplete()
  function field(...keys) {
    let value
    for (const key of keys) {
      for (const candidate of [meta[key], data[key]]) {
        if (candidate === undefined) continue
        if (value !== undefined && value !== candidate) incomplete()
        value = candidate
      }
    }
    return value
  }

  const total = field('total')
  const pages = field('totalPages')
  const number = field('page', 'currentPage')
  const limit = field('limit', 'pageSize')
  const hasMore = field('hasNextPage', 'hasNext', 'hasMore')
  const next = field('nextPage')
  const more = pages === undefined ? allowFlags && hasMore === true : page < pages
  if ((page > 1 || more) && size === 0) incomplete()
  if (page > 1 && pages === undefined && typeof hasMore !== 'boolean') incomplete()
  // Không suy đoán cách lấy trang tiếp theo với cursor hoặc cấu trúc metadata khác.
  if (field('nextCursor') != null || field('pageInfo') != null || field('cursor') != null ||
      field('offset') != null || data.meta != null) incomplete()
  if (number !== undefined && number !== page) incomplete()
  if (total !== undefined && (!Number.isSafeInteger(total) || total < size)) incomplete()
  if (pages !== undefined && (!Number.isSafeInteger(pages) || pages > maxPages ||
      (pages < page && !(page === 1 && pages === 0 && size === 0)))) incomplete()
  if (pages > 1 && (number === undefined || total === undefined || size === 0)) incomplete()
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1 || size > limit ||
      (pages > 1 && (Math.ceil(total / limit) !== pages || (more && size !== limit))))) incomplete()
  if (hasMore !== undefined && hasMore !== more) incomplete()
  if (next !== undefined && next !== (more ? page + 1 : null)) incomplete()
  if ((data.pagination || number !== undefined || limit !== undefined) &&
      total === undefined && pages === undefined && hasMore === undefined) incomplete()
  return { total, pages, more, limit, numbered: number !== undefined }
}

function recordId(row, key) {
  const id = key === 'bundles' ? row?.bundleId ?? row?._id
    : key === 'fineRules' ? row?._id ?? row?.id : row?._id
  if (Number.isSafeInteger(id)) return String(id)
  const value = typeof id === 'string' ? id.trim() : ''
  return value === '.' || value === '..' ? '' : value
}

export async function collectPages(request, key, signal, { allowFlags = false, vehicleKey } = {}) {
  const rows = []
  const ids = new Set()
  const previousVehicles = new Set()
  let first
  for (let page = 1; page <= maxPages; page++) {
    signal?.throwIfAborted()
    const data = await request(page === 1 ? {} : { page }, signal)
    signal?.throwIfAborted()
    const batch = Array.isArray(data) ? data : data?.[key]
    if (data?.success === false || !Array.isArray(batch)) incomplete()
    const meta = pageInfo(data, page, batch.length, allowFlags)
    first ??= meta
    if (meta.total !== first.total || meta.pages !== first.pages ||
        meta.limit !== first.limit || meta.numbered !== first.numbered) incomplete()

    const paged = page > 1 || meta.more
    const vehicles = new Set()
    for (const row of batch) {
      const id = recordId(row, key)
      // Danh sách xe cũ có thể chỉ định danh bằng biển số. Không gộp các xe UNKNOWN.
      const plate = paged && vehicleKey ? vehicleKey(row) : ''
      if (paged && !id && !plate) incomplete()
      if (plate) {
        if (previousVehicles.has(plate)) incomplete()
        vehicles.add(plate)
      }
      if (id) {
        if (ids.has(id)) incomplete()
        ids.add(id)
      }
      rows.push(row)
    }
    if (!meta.more) {
      if (meta.total !== undefined && rows.length !== meta.total) incomplete()
      return rows
    }
    if (rows.length >= meta.total) incomplete()
    for (const plate of vehicles) previousVehicles.add(plate)
  }
  incomplete()
}

export function loadHistoryPages(request, key, sessionId, signal, vehicleKey) {
  const scoped = params => request(sessionId ? { ...params, sessionId } : params, signal)
  return collectPages(scoped, key, signal, { allowFlags: true, vehicleKey })
}
