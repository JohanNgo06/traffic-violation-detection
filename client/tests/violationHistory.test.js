import assert from 'node:assert/strict'
import { test } from 'node:test'
import { read, write } from 'xlsx'
import { loadHistoryPages } from '../src/services/violationPages.js'
import { filterHistory, normalizeBundle, normalizeViolation } from '../src/utils/violation.js'
import { buildViolationWorkbook } from '../src/utils/violationExcel.js'

const legacy = {
  sessionId: '000123',
  trackId: '0042',
  vehicleType: 'motorcycle',
  violationType: 'RED_LIGHT',
  timestampInVideo: '12.75',
}
const first = {
  ...legacy,
  licensePlate: '59B1-123.45',
  fineAmount: '5000000',
  violationCount: 1,
  reviewStatus: 'Đã duyệt',
  token: 'not-for-export',
}
const second = { ...first, violationType: 'WRONG_LANE', fineAmount: 0, timestampInVideo: 0 }
const pair = {
  bundleId: '0004',
  sessionTitle: 'Ngã tư Nguyễn Huệ',
  violations: [first, second],
}
const filters = { sessionId: legacy.sessionId, search: '', vehicleType: '', violationType: '' }

function roundTrip(records, grouped = false) {
  const book = buildViolationWorkbook(records, grouped)
  const bytes = write(book, { type: 'array', bookType: 'xlsx', bookSST: true, compression: true })
  return read(bytes, { type: 'array', cellStyles: true })
}

test('normalization preserves a real zero, rejects absent times and does not infer review status', () => {
  const old = normalizeViolation({ ...legacy, trackId: 0, licensePlate: 'UNKNOWN', timestampInVideo: '' })
  assert.equal(old.plate, null)
  assert.equal(old.fineAmount, null)
  assert.equal(old.timestampInVideo, null)
  assert.equal(old.trackId, '0')
  assert.equal(old.reviewStatus, '')
  assert.equal(normalizeViolation(second).fineAmount, 0)
  assert.equal(normalizeViolation(second).timestampInVideo, 0)
})

test('plate, track, session and type filters keep the whole matching group', () => {
  const other = { ...first, sessionId: 'other' }
  const options = { ...filters, vehicleType: 'motorbike', violationType: 'WRONG_LANE', search: '59b112345' }
  const rows = [first, second, { ...other, violationType: 'WRONG_LANE' }].map(normalizeViolation)
  assert.deepEqual(filterHistory(rows, options), [rows[1]])
  const groups = [normalizeBundle(pair), normalizeBundle({ violations: [other, other] })]
  const result = filterHistory(groups, options)
  assert.equal(result.length, 1)
  assert.equal(result[0].violations.length, 2)
  assert.equal(filterHistory(groups, { ...filters, search: '0042' }).length, 1)
  assert.equal(filterHistory(groups, { ...filters, vehicleType: 'bus' }).length, 0)
})

test('server group identity is preserved and inconsistent or incomplete groups are rejected', () => {
  const group = normalizeBundle({ violations: [legacy, { ...legacy, violationType: 'SPEEDING' }] })
  assert.equal(group.bundleId, '')
  assert.equal(group.plate, null)
  assert.throws(() => normalizeBundle({ violations: [first] }))
  assert.throws(() => normalizeBundle({ violations: [first, { ...second, trackId: 99 }] }))
  assert.throws(() => normalizeBundle({ violations: [first, { ...second, sessionId: 'other' }] }))
})

test('server totals win, sums require every amount, repeat count never multiplies a fine', () => {
  assert.equal(normalizeBundle({ ...pair, totalFineAmount: 0 }).totalFineAmount, 0)
  assert.equal(normalizeBundle({ ...pair, totalFineAmount: '40' }).totalFineAmount, 40)
  assert.equal(normalizeBundle(pair).totalFineAmount, 5000000)
  const third = { ...first, violationType: 'SPEEDING', violationCount: 9, fineAmount: 100000 }
  assert.equal(normalizeBundle({ violations: [first, second, third] }).totalFineAmount, 5100000)
  for (const fineAmount of [null, undefined, -1, false, '']) {
    assert.equal(normalizeBundle({ violations: [first, { ...second, fineAmount }] }).totalFineAmount, null)
  }
})

test('the list workbook round-trips Vietnamese strings, numeric times and amounts, and blank unknowns', () => {
  const rows = [first, second, { ...legacy, timestampInVideo: null }].map(normalizeViolation)
  const book = roundTrip(rows)
  assert.deepEqual(book.SheetNames, ['Danh sách biên bản'])
  const sheet = book.Sheets[book.SheetNames[0]]
  assert.equal(sheet['!ref'], 'A1:J4')
  assert.equal(sheet['!cols'].length, 10)
  assert.equal(sheet.E2.v, 'Vượt đèn đỏ')
  assert.equal(sheet.B4.v, 'Chưa rõ biển')
  assert.equal(sheet.C2.v, '0042')
  assert.equal(sheet.H2.v, '000123')
  assert.equal(sheet.I2.v, 'Đã duyệt')
  assert.equal(sheet.J2.v, 1)
  for (const cell of ['B2', 'C2', 'H2']) assert.equal(sheet[cell].t, 's')
  assert.equal(sheet.F2.v, 12.75)
  assert.equal(sheet.G2.v, 5000000)
  for (const cell of ['F3', 'G3']) {
    assert.equal(sheet[cell].t, 'n')
    assert.equal(sheet[cell].v, 0)
  }
  for (const cell of ['F4', 'G4', 'J4']) assert.equal(sheet[cell], undefined)
  assert(!JSON.stringify(sheet).includes(first.token))
})

test('two worksheets link only filtered bundles and retain missing totals as blank', () => {
  const groups = [normalizeBundle(pair), normalizeBundle({ violations: [first, legacy] })]
  const book = roundTrip(filterHistory(groups, filters), true)
  assert.deepEqual(book.SheetNames, ['Tổng hợp nhóm vi phạm', 'Chi tiết vi phạm'])
  const [summary, details] = book.SheetNames.map(name => book.Sheets[name])
  assert.equal(summary['!ref'], 'A1:I3')
  assert.equal(details['!ref'], 'A1:L5')
  assert.equal(summary.B2.v, '0004')
  assert.equal(summary.F2.v, pair.sessionTitle)
  assert.equal(summary.I2.v, 5000000)
  assert.equal(summary.I3, undefined)
  assert.equal(summary.B3.v, '')
  assert.equal(details.B3.v, summary.B2.v)
  assert.equal(details.A4.v, summary.A3.v)
  assert.equal(details.G3.v, 'Đi sai làn')
  assert.equal(details.I3.v, 0)
  assert.equal(details.I5, undefined)
})

test('formula-like fields are strings in the saved file, never formulas', () => {
  const row = normalizeViolation({
    ...first, licensePlate: '=1+1', trackId: '+0042', sessionId: '-001', reviewStatus: '@test',
  })
  const sheet = roundTrip([row]).Sheets['Danh sách biên bản']
  for (const [cell, value] of [['B2', '=1+1'], ['C2', '+0042'], ['H2', '-001'], ['I2', '@test']]) {
    assert.equal(sheet[cell].v, value)
    assert.equal(sheet[cell].t, 's')
    assert.equal(sheet[cell].f, undefined)
  }
})

test('all pages stay scoped to the requested session and partial results are never returned', async () => {
  const fetchPage = async ({ sessionId, page = 1 }) => {
    assert.equal(sessionId, legacy.sessionId)
    return { violations: [{ ...first, _id: String(page) }], pagination: { page, totalPages: 3, total: 3 } }
  }
  const rows = await loadHistoryPages(fetchPage, 'violations', legacy.sessionId)
  assert.deepEqual(rows.map(item => item._id), ['1', '2', '3'])
  const broken = params => params.page ? Promise.reject(new Error('page failed')) : fetchPage(params)
  await assert.rejects(loadHistoryPages(broken, 'violations', legacy.sessionId), /page failed/)
  await assert.rejects(loadHistoryPages(async () => ({ total: 2, bundles: [pair] }), 'bundles'))
  await assert.rejects(loadHistoryPages(async () => ({ total: 2, bundles: [] }), 'bundles'))
  await assert.rejects(loadHistoryPages(async () => ({}), 'bundles'))
  assert.deepEqual(await loadHistoryPages(async () => ({ total: 0, bundles: [] }), 'bundles'), [])
})
