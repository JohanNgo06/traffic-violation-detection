import { utils, writeFile } from 'xlsx'
import { bundleIssue, vehicleLabels, violationLabels } from './violation.js'

const columns = [
  'STT', 'Biển số xe', 'Track ID', 'Loại phương tiện', 'Loại vi phạm',
  'Thời điểm vi phạm (giây)', 'Tiền phạt (VNĐ)', 'Mã phiên', 'Trạng thái hậu kiểm', 'Số lần vi phạm',
]
const widths = [8, 20, 18, 21, 24, 27, 22, 32, 24, 18]

function vehicleCells(item) {
  return [item.plate ?? 'Chưa rõ biển', item.trackId, vehicleLabels[item.vehicleType] || item.vehicleType]
}

function violationRow(item, index) {
  return [
    index + 1, ...vehicleCells(item), violationLabels[item.violationType] || item.violationType,
    item.timestampInVideo, item.fineAmount, item.sessionId, item.reviewStatus, item.violationCount,
  ]
}

function addSheet(book, name, header, sizes, rows) {
  if (rows.length > 1048575) throw new RangeError('Số dòng vượt giới hạn của Excel.')
  // Chỉ dùng giá trị nguyên thủy đã chọn. Chuỗi kể cả "=..." là ô văn bản, không có thuộc tính f.
  const sheet = utils.aoa_to_sheet([header, ...rows])
  sheet['!cols'] = sizes.map(wch => ({ wch }))
  sheet['!autofilter'] = { ref: sheet['!ref'] }
  utils.book_append_sheet(book, sheet, name)
}

export function buildViolationWorkbook(items, grouped) {
  const book = utils.book_new()
  if (!grouped) {
    addSheet(book, 'Danh sách biên bản', columns, widths, items.map(violationRow))
    return book
  }

  // Bảng trung gian dữ liệu cũ phải ghi rõ nếu thiếu định danh. Luồng tải tệp
  // kiểm tra lại toàn bộ nhóm trước khi gọi writeFile.
  if (items.some(group => group.issue)) throw new Error('Nhóm vi phạm chưa được xác minh.')
  const unverified = items.some(group => bundleIssue(group))
  const groupColumns = [unverified ? 'STT nhóm (chưa xác minh)' : 'STT nhóm', 'Mã nhóm']
  const summary = []
  const details = []
  items.forEach((group, index) => {
    const link = [index + 1, group.bundleId]
    summary.push([
      ...link, ...vehicleCells(group), group.sessionTitle, group.sessionId,
      group.violations.length, group.totalFineAmount,
    ])
    group.violations.forEach((item, row) => details.push([...link, ...violationRow(item, row)]))
  })
  addSheet(book, 'Tổng hợp nhóm vi phạm', [
    ...groupColumns, 'Biển số xe', 'Track ID', 'Loại phương tiện', 'Tên phiên', 'Mã phiên',
    'Số lỗi', 'Tổng tiền phạt (VNĐ)',
  ], [13, 32, 20, 18, 21, 36, 32, 10, 26], summary)
  addSheet(book, 'Chi tiết vi phạm', [...groupColumns, ...columns], [13, 32, ...widths], details)
  return book
}

export function downloadViolationWorkbook(items, grouped) {
  if (grouped && items.some(group => bundleIssue(group))) {
    throw new Error('Không thể xuất Excel khi còn nhóm chưa xác minh.')
  }
  const book = buildViolationWorkbook(items, grouped)
  const now = new Date()
  const stamp = [now.getFullYear(), now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()]
    .map(value => String(value).padStart(2, '0')).join('-')
  const prefix = grouped ? 'nhom-vi-pham' : 'bien-ban'
  writeFile(book, `${prefix}-${stamp}.xlsx`, { bookType: 'xlsx', bookSST: true, compression: true })
}
