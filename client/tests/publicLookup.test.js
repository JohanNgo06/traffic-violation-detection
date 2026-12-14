import test from 'node:test'
import assert from 'node:assert/strict'
import { lookupFailure, lookupPlate, publicLookupResult } from '../src/services/publicLookup.js'
import { lookupLink } from '../src/utils/violationReview.js'
import { formatVnd } from '../src/utils/violation.js'

const api = 'https://traffic.example/api'
const plate = '51A-123.45'
const photo = api + '/public/evidence/test.jpg'
const item = {
  isPublic: true, violationType: 'WRONG_LANE', fineAmount: 0,
  publicImageUrl: photo, licensePlate: '51a12345',
}
const data = { licensePlate: plate, vehicleType: 'car', violations: [item] }
const result = (extra = {}) => publicLookupResult({ ...data, ...extra }, plate, api)

test('plate normalization accepts varied formats and rejects missing, unknown or excessive input', () => {
  assert.equal(lookupPlate(' 51a - 12 3.45 '), plate)
  assert.equal(lookupPlate('29h1 12345'), '29H112345')
  assert.equal(lookupPlate('đb-23'), 'ĐB-23')
  for (const value of [null, undefined, '', '    ', 'unknown', ' UN.KN-OWN ', '.-', 'a'.repeat(25),
    '12&token=abc', '<img>', {}, 12]) assert.equal(lookupPlate(value), null)
})

test('the existing PDF link encodes the exact plate and requires no credentials', () => {
  const url = new URL(lookupLink(' 51a - 123.45 ', 'https://traffic.example/other?token=x'))
  assert.equal(url.pathname, '/tra-cuu')
  assert.deepEqual([...url.searchParams], [['plate', plate]])
  assert.equal(lookupPlate(url.searchParams.get('plate')), plate)
  assert.equal(lookupLink('UNKNOWN'), null)
})

test('projects only public facts and never interprets review or video position as payment or occurrence', () => {
  const unknown = result({ violations: [{
    ...item, _id: 'internal', trackId: 'internal', user: 'internal', sessionId: 'internal',
    reviewStatus: 'VERIFIED', processingStatus: 'REJECTED', timestampInVideo: 123, createdAt: '2026-01-01',
    fullImageUrl: 'internal', cropImageUrl: 'internal', token: 'internal',
  }] })
  assert.equal(unknown.state, 'ready')
  assert.equal(unknown.count, null)
  assert.equal(unknown.amount, null)
  assert.deepEqual(unknown.records, [{
    type: 'WRONG_LANE', title: 'Đi sai làn', fine: 0, vehicle: 'Ô tô',
    location: '', basis: '', photo, status: null, occurred: null,
  }])
})

test('uses explicit unresolved totals, independently of individual fines or review status', () => {
  const ready = result({
    unresolvedCount: 3, unresolvedFineAmount: '1234000', updatedAt: '2026-03-05T07:35:00Z',
    violations: [
      { ...item, reviewStatus: 'REJECTED', processingStatus: 'PAID', occurredAt: '2026-02-30' },
      { ...item, violationType: 'SPEEDING', processingStatus: 'UNPROCESSED', fineAmount: null },
    ],
  })
  assert.equal(ready.count, 3)
  assert.equal(formatVnd(ready.amount), '1.234.000đ')
  assert.match(ready.updated, /14:35/)
  assert.equal(ready.records[0].occurred, null)
  assert.equal(ready.records[0].status, 'Đã nộp phạt')
  assert.equal(ready.records[1].status, 'Chưa xử lý')
  assert.equal(ready.records[1].fine, null)
  assert.equal(formatVnd(ready.records[0].fine), '0đ')
})

test('empty search is distinct from explicit clearance, unsupported, invalid and hidden records', () => {
  assert.equal(result({ violations: [] }).state, 'empty')
  const clear = result({ violations: [], unresolvedCount: 0, unresolvedFineAmount: 0 })
  assert.equal(clear.state, 'ready')
  assert.equal(clear.count, 0)
  assert.equal(clear.amount, 0)
  assert.equal(result({ isPublic: false }).state, 'restricted')
  for (const extra of [
    { violations: null }, { success: false }, { licensePlate: 'UNKNOWN' }, { licensePlate: 'Other' },
    { violations: [{ ...item, licensePlate: 'Other' }] }, { violations: [item, { ...item, isPublic: false }] },
    { violations: [{ ...item, isPublic: undefined }] }, { violations: [{ ...item, violationType: 'constructor' }] },
    { unresolvedCount: 0, unresolvedFineAmount: 500 }, { violations: [], unresolvedCount: 1 },
    { violations: [], hasMore: true },
    { unresolvedCount: 0, violations: [{ ...item, processingStatus: 'UNPROCESSED' }] },
  ]) assert.deepEqual(result(extra), { state: 'invalid' })
})

test('evidence must be an explicit public URL on the configured API origin', () => {
  for (const publicImageUrl of [
    null, '/uploads/photo.jpg', '/api/public/photo.jpg', 'javascript:alert(1)', 'data:image/svg+xml;base64,QQ==',
    'https://other.example/api/public/photo.jpg', 'https://user:pass@traffic.example/api/public/photo.jpg',
    photo + '?token=secret', photo + '#credentials', api + '/public/../private.jpg',
    api + '/public/%2Fsecret', api + '/admin/photo.jpg',
  ]) {
    const { records } = result({ violations: [{ ...item, publicImageUrl, fullImageUrl: photo }] })
    assert.equal(records[0].photo, null)
  }
})

test('request failures never claim that there are no violations', () => {
  for (const [status, state] of [[400, 'rejected'], [401, 'restricted'], [403, 'restricted'],
    [404, 'unsupported'], [429, 'limited'], [500, 'failed']]) {
    assert.equal(lookupFailure({ response: { status } }), state)
  }
  assert.equal(lookupFailure(new Error('network')), 'offline')
})
