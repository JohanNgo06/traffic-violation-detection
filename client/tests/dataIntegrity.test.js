import assert from 'node:assert/strict'
import test from 'node:test'
import { serviceUrls } from '../src/api/apiConfig.js'
import { loadHistoryPages } from '../src/services/violationPages.js'
import { loadDashboardRows } from '../src/services/dashboardData.js'
import { loadFineRules } from '../src/services/fineRuleData.js'
import { loadVehicles } from '../src/services/vehicleData.js'
import { publicLookupResult } from '../src/services/publicLookup.js'
import { filterHistory, normalizeViolation, readBundle } from '../src/utils/violation.js'
import { buildViolationWorkbook } from '../src/utils/violationExcel.js'
import { singleReport, groupReport, lookupLink } from '../src/utils/violationReview.js'

const a = Object.freeze({
  _id: '1', sessionId: 's', trackId: 0, violationType: 'RED_LIGHT',
  licensePlate: 'QA-1', fineAmount: 200, cropImageUrl: '/photo.jpg',
})
const b = { ...a, _id: '2', violationType: 'WRONG_LANE', fineAmount: 50 }
const item = normalizeViolation(a)
const pair = { bundleId: 'G', sessionId: 's', violations: [a, b] }

test('F09 verifies violation IDs across the response, event and member rows', () => {
  const report = singleReport({
    report: { reportCode: 'DOC', violationId: '1', violation: a, violations: [a] },
  }, item)
  assert.equal(report.verified, true)
  assert.equal(report.reportCode, 'DOC')
  assert.equal(report.totalFineAmount, 200)
  for (const response of [
    { report: { violationId: '1', violations: [{ ...b, licensePlate: 'QA-2' }] } },
    { report: { violationId: '1', violation: b } },
    { violationId: '2', report: a },
    { report: { ...a, violationId: '2' } },
    { report: { ...a, violations: [a, { ...a, violationId: '2' }] } },
    { report: { ...a, violations: [a, b] } },
    { report: { violation: a, trackId: 8 } },
    { report: { violation: a, sessionId: 'other' } },
    { report: { ...a, _id: ['1'] } },
  ]) assert.throws(() => singleReport(response, item))
})

test('F09 a report code, session and track cannot stand in for a violation ID', () => {
  const event = { ...a, _id: undefined, sessionId: '1', trackId: 1 }
  const result = singleReport({ report: { ...event, reportCode: '1' } }, normalizeViolation({ ...event, _id: '1' }))
  assert.equal(result.verified, false)
  assert.equal(result.totalFineAmount, null)
  assert.equal(result.cropImageUrl, undefined)
  assert.equal(result.id, undefined)
  assert.equal(singleReport({ report: { violationId: '1', violations: [{ ...a, _id: undefined }] } }, item).verified, false)
})

test('F10 formatting differences preserve original plates and verified group facts', () => {
  const group = readBundle({ ...pair, licensePlate: 'qa.1', violations: [a, { ...b, licensePlate: 'q A 1' }] })
  assert.equal(group.issue, undefined)
  assert.equal(group.plate, 'qa.1')
  assert.equal(group.violations[1].plate, 'q A 1')
  assert.equal(group.totalFineAmount, 250)
  assert.equal(groupReport(group).verified, true)
  assert.equal(buildViolationWorkbook([group], true).SheetNames.length, 2)
})

test('F10 inconsistent groups cannot expose a total or issue a draft or workbook', () => {
  const other = { ...b, licensePlate: 'QA-2' }
  for (const raw of [
    { ...pair, licensePlate: 'QA-2' }, { ...pair, violations: [a, other] },
    { ...pair, violations: [a, { ...b, sessionId: 'another' }] },
    { ...pair, violations: [a, { ...b, _id: '1' }] },
    { ...pair, violations: [a, { ...b, bundleId: 'other' }] },
    { ...pair, violations: [a, { ...b, violationId: 'other' }] },
  ]) {
    const group = readBundle(raw)
    assert.match(group.issue, /không nhất quán/)
    assert.equal(group.totalFineAmount, null)
    assert.equal(group.violations[0].id, '1')
    assert.equal(group.violations[1].fineAmount, 50)
    assert.throws(() => groupReport(group))
    assert.throws(() => buildViolationWorkbook([readBundle(pair), group], true))
  }
})

test('F10 unknown or missing information is not a confirmed contradiction', () => {
  for (const raw of [
    null, { ...pair, violations: [] }, { ...pair, bundleId: '' },
    { ...pair, violations: [a, { ...b, _id: null }] },
    { ...pair, violations: [a, { ...b, sessionId: undefined }] },
    { ...pair, violations: [a, { ...b, licensePlate: null }] },
    { ...pair, violations: [a, b].map(row => ({ ...row, licensePlate: 'UNKNOWN' })) },
    { ...pair, totalFineAmount: 0 }, { ...pair, totalFineAmount: 'bad' },
  ]) {
    const group = readBundle(raw)
    assert.match(group.issue, /Chưa thể xác minh/)
    assert.equal(group.totalFineAmount, null)
    assert.throws(() => groupReport(group))
    assert.throws(() => buildViolationWorkbook([group], true))
  }
  const partial = readBundle({ ...pair, violations: [a, { ...b, fineAmount: null }] })
  assert.equal(partial.totalFineAmount, null)
  assert.equal(groupReport(partial).incomplete, true)
  const zero = readBundle({ ...pair, violations: [a, b].map(row => ({ ...row, fineAmount: 0 })), totalFineAmount: 0 })
  assert.equal(zero.totalFineAmount, 0)
})

test('F10 a session or plate filter cannot silently drop a conflicting member from export checks', () => {
  const group = readBundle({
    ...pair, sessionId: 'other', licensePlate: 'QA-1',
    violations: [a, { ...b, sessionId: 'other', licensePlate: 'QA-2' }],
  })
  const selected = filterHistory([group], { sessionId: 's', search: 'qa2', vehicleType: '', violationType: '' })
  assert.equal(selected.length, 1)
  assert.throws(() => buildViolationWorkbook(selected, true))
})

test('F11 repeated pages without IDs stop immediately, even if metadata keeps advancing', async () => {
  for (const key of ['violations', 'bundles', 'fineRules']) {
    let calls = 0
    await assert.rejects(loadHistoryPages(async () => ({
      [key]: [{ ...a, _id: undefined }], page: ++calls, hasNextPage: true,
    }), key), /chưa đầy đủ/)
    assert.equal(calls, 1)
  }
})

test('F11 rejects ambiguous progression, cursor pagination, empty pages and partial counts', async () => {
  for (const meta of [
    { nextCursor: 'same' }, { cursor: 'same' }, { pageInfo: { hasNextPage: true } },
    { page: 1, hasNextPage: true, nextPage: 1 }, { page: 1, totalPages: 51, total: 51 },
    { total: 5 }, { page: 1 }, { total: 1, pagination: { total: 2 } },
    { hasNextPage: false, hasMore: true }, { page: 1, totalPages: 2, total: 2, hasNext: false },
  ]) {
    const request = async () => ({ ...meta, violations: [a] })
    await assert.rejects(loadHistoryPages(request, 'violations'))
    await assert.rejects(loadDashboardRows(request, 'violations'))
  }
  await assert.rejects(loadHistoryPages(async () => ({ violations: [], hasMore: true }), 'violations'))
})

test('F11 repeated IDs, wrong page, late errors and changing totals discard the entire collection', async () => {
  const first = { page: 1, violations: [a], total: 2, totalPages: 2 }
  const last = { ...first, page: 2, violations: [b] }
  for (const next of [first, { ...last, total: 3 }, { ...last, violations: [a] }, { ...last, violations: [] }, null]) {
    const request = async ({ page }) => {
      if (!page) return first
      if (!next) throw new Error('offline')
      return next
    }
    await assert.rejects(loadHistoryPages(request, 'violations'))
  }
})

test('F11 caps flag-driven pagination and checks cancellation immediately after awaiting a page', async () => {
  let calls = 0
  await assert.rejects(loadHistoryPages(async () => ({
    page: ++calls, hasMore: true, violations: [{ ...a, _id: calls }],
  }), 'violations'))
  assert.equal(calls, 50)
  const controller = new AbortController()
  const request = async (params, signal) => {
    assert.equal(signal, controller.signal)
    assert.deepEqual(params, { sessionId: 's' })
    controller.abort()
    return { violations: [a], hasMore: true }
  }
  await assert.rejects(loadHistoryPages(request, 'violations', 's', controller.signal), { name: 'AbortError' })
})

test('F11 rule IDs and vehicle plates stop repeated pages independently of summary values', async () => {
  await assert.rejects(loadFineRules(async ({ page = 1 }) => ({
    rules: [{ id: 'rule', minFine: page }], page, total: 2, totalPages: 2,
  })))
  await assert.rejects(loadVehicles(async ({ page = 1 }) => ({
    vehicles: [{ licensePlate: page === 1 ? 'QA-1' : 'qa.1', violationCount: page + 1 }],
    page, hasMore: page === 1,
  })))
})

const remote = serviceUrls({
  DEV: false, VITE_API_BASE_URL: 'https://api.example.test/api/',
  VITE_MEDIA_BASE_URL: 'https://cdn.example.test/files/',
  VITE_SOCKET_URL: 'https://socket.example.test/', VITE_STREAM_BASE_URL: 'https://stream.example.test/',
  VITE_PUBLIC_BASE_URL: 'https://lookup.example.test/',
})

test('F12 development defaults are separate from unconfigured production', () => {
  const dev = serviceUrls({ DEV: true })
  assert.equal(dev.api, 'http://localhost:5000/api')
  assert.equal(dev.socket, 'http://localhost:5000')
  assert.equal(dev.mediaUrl('uploads/one.jpg'), 'http://localhost:5000/uploads/one.jpg')
  assert.equal(dev.streamUrl(null, 'abc'), 'http://localhost:8000/stream/abc')
  const prod = serviceUrls({ DEV: false }, 'https://client.example.test')
  assert.equal(prod.api, '')
  assert.equal(prod.socket, '')
  assert.equal(prod.streamUrl(null, 'abc'), '')
  assert.equal(prod.mediaUrl('/uploads/one.jpg'), '')
  assert.equal(serviceUrls({ VITE_API_BASE_URL: '/api/' }, 'https://client.example.test').api, 'https://client.example.test/api')
})

test('F12 HTTPS services have independent origins and never double-prefix paths', () => {
  assert.equal(remote.api, 'https://api.example.test/api')
  assert.equal(remote.socket, 'https://socket.example.test')
  assert.equal(remote.mediaUrl('one.jpg'), 'https://cdn.example.test/files/one.jpg')
  assert.equal(remote.mediaUrl('files/one.jpg'), 'https://cdn.example.test/files/one.jpg')
  assert.equal(remote.mediaUrl('/uploads/x.jpg'), 'https://cdn.example.test/uploads/x.jpg')
  assert.equal(remote.mediaUrl('https://other.example.test/p.jpg'), 'https://other.example.test/p.jpg')
  assert.equal(remote.streamUrl('/stream/a'), 'https://stream.example.test/stream/a')
  assert.equal(remote.streamUrl('stream/a'), 'https://stream.example.test/stream/a')
  assert.equal(remote.streamUrl('https://other.example.test/a'), 'https://other.example.test/a')
  const api = serviceUrls({ VITE_API_BASE_URL: remote.api })
  assert.equal(api.mediaUrl('api/photo'), 'https://api.example.test/api/photo')
})

test('F12 rejects malformed resources, active schemes, credentials and protocol-relative hosts', () => {
  for (const value of [null, undefined, {}, true, [], 42, '', '  ', 'file:///a', 'javascript:alert(1)',
    'https://', 'data:image/svg+xml,a', 'https://a:b@private.test/a', '//other.test/a', 'http:/a']) {
    assert.equal(remote.mediaUrl(value), '')
    assert.equal(remote.streamUrl(value), '')
  }
})

test('F12 public evidence stays within the public API scope and printed links contain only the plate', () => {
  const data = { licensePlate: 'QA-1', violations: [{ ...a, publicImageUrl: 'https://cdn.example.test/files/x', isPublic: true }] }
  assert.equal(publicLookupResult(data, 'QA-1', remote.api).records[0].photo, null)
  assert.equal(lookupLink('QA-1', remote.publicBase), 'https://lookup.example.test/tra-cuu?plate=QA-1')
  for (const base of [undefined, 'http://localhost:5173', 'https://127.0.0.1', 'http://[::1]']) {
    assert.equal(lookupLink('QA-1', base), '/tra-cuu?plate=QA-1')
  }
})
