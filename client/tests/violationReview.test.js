import { test } from 'node:test'
import assert from 'node:assert/strict'
import { amountInVietnamese } from '../src/utils/amountInVietnamese.js'
import { normalizeBundle, normalizeViolation } from '../src/utils/violation.js'
import {
  groupReport, lookupLink, normalizedPlate, reviewConfirmed, reviewPayload, singleReport,
} from '../src/utils/violationReview.js'

const raw = {
  _id: 'v1', sessionId: 'session', trackId: 0, vehicleType: 'motorbike',
  violationType: 'RED_LIGHT', timestampInVideo: '12.75', licensePlate: '59B1-123.45',
  fullImageUrl: '/full.jpg', cropImageUrl: '/crop.jpg', plateImageUrl: '/plate.jpg',
  fineAmount: 5000000, violationCount: 2, reviewStatus: 'PENDING',
}
const item = normalizeViolation(raw)

test('whole VND amounts in Vietnamese preserve zeros within three-digit groups', () => {
  for (const [number, expected] of [
    [0, 'Không đồng'], [105, 'Một trăm lẻ năm đồng'], [124, 'Một trăm hai mươi tư đồng'],
    [1015, 'Một nghìn không trăm mười lăm đồng'], [21000, 'Hai mươi mốt nghìn đồng'],
    [5000000, 'Năm triệu đồng'], ['1000005', 'Một triệu không trăm lẻ năm đồng'],
    [2000000000, 'Hai tỷ đồng'], [1005000021, 'Một tỷ không trăm lẻ năm triệu không trăm hai mươi mốt đồng'],
    [1000000000000, 'Một nghìn tỷ đồng'],
  ]) assert.equal(amountInVietnamese(number), expected)
  for (const value of [null, undefined, '', -1, false, 2.5, '1.000', NaN, Infinity, 2 ** 53]) {
    assert.equal(amountInVietnamese(value), null)
  }
})

test('review payload contains only the decision and a deliberately entered plate', () => {
  assert.deepEqual(reviewPayload(' 59b1 - 123.45 ', 'VERIFIED'), {
    licensePlate: '59B1-123.45', reviewStatus: 'VERIFIED',
  })
  assert.deepEqual(reviewPayload('', 'REJECTED'), { licensePlate: null, reviewStatus: 'REJECTED' })
  for (const value of [' UNKNOWN ', '', '   ', '---']) {
    assert.equal(normalizedPlate(value), null)
    assert.throws(() => reviewPayload(value, 'VERIFIED'))
  }
  assert.throws(() => reviewPayload('ABC', 'OTHER'))
})

test('review requires confirmation, rejects mismatched or explicitly failed acknowledgements', () => {
  const payload = reviewPayload(item.plate, 'VERIFIED')
  assert(reviewConfirmed({ violation: { ...raw, ...payload } }, item, payload))
  assert(reviewConfirmed({ success: true }, item, payload))
  for (const response of [
    {}, null, '<html>', { success: false, ...payload }, { ...payload, _id: 'v2' },
    { ...payload, sessionId: 'wrong' }, { ...payload, licensePlate: 'UNKNOWN' }, { violation: raw },
  ]) assert.equal(reviewConfirmed(response, item, payload), false)
})

test('a report keeps supplied facts, and never reuses the database ID as a report code', () => {
  const report = singleReport({ report: { ...raw, totalFineAmount: 0, totalFineInWords: 'Không đồng chẵn' } }, item)
  assert.equal(report.totalFineAmount, 0)
  assert.equal(report.totalFineInWords, 'Không đồng chẵn')
  assert.equal(report.reportCode, '')
  assert.equal(report.violations[0].occurredAt, '')
  assert.equal(report.violations[0].timestampInVideo, 12.75)
  assert.equal(report.violations[0].legalBasis, '')
  assert.equal(item.plateImageUrl, raw.plateImageUrl)
  const partial = singleReport({ violationType: raw.violationType }, item)
  assert.equal(partial.totalFineAmount, null)
  assert.equal(partial.totalFineInWords, null)
  assert(partial.incomplete)
  assert.throws(() => singleReport({}, item))
  assert.throws(() => singleReport({ ...raw, _id: 'mismatch' }, item))
  assert.throws(() => singleReport({ ...raw, sessionId: 'other' }, item))
})

test('draft bundle report uses member facts and never assumes an unknown fine is zero', () => {
  const group = normalizeBundle({
    sessionTitle: 'Camera số 2',
    violations: [raw, { ...raw, _id: 'v2', violationType: 'WRONG_WAY', fineAmount: null }],
  })
  const report = groupReport(group)
  assert.equal(report.violations.length, 2)
  assert.equal(report.violations[0].sessionTitle, 'Camera số 2')
  assert.equal(report.totalFineAmount, null)
  assert.equal(report.totalFineInWords, null)
  assert.equal(report.bundleId, '')
  assert(report.incomplete)
  assert.equal(groupReport({ ...group, totalFineAmount: 5000000 }).totalFineInWords, 'Năm triệu đồng')
})

test('a multi-event report cannot assign a shared image or legal text to each offence', () => {
  const result = singleReport({
    ...raw, legalBasis: 'Thông tin chung', violations: [
      { ...raw, legalBasis: 'Căn cứ của lỗi đầu' },
      { violationType: 'WRONG_LANE', timestampInVideo: 15, fineAmount: 0 },
    ],
  }, item)
  assert.equal(result.violations[0].legalBasis, 'Căn cứ của lỗi đầu')
  assert.equal(result.violations[1].legalBasis, '')
  assert.equal(result.violations[1].cropImageUrl, '')
  assert.equal(result.totalFineAmount, raw.fineAmount)
  assert(result.incomplete)
  assert.throws(() => singleReport({ ...raw, trackId: 3 }, item))
})

test('public links allow only the plate parameter and omit unknown plates and credentials', () => {
  assert.equal(lookupLink('unknown', 'https://example.test'), null)
  assert.equal(lookupLink(' 51a+&01 '), '/tra-cuu?plate=51A%2B%2601')
  assert.equal(lookupLink('AB', 'https://example.test/private?token=secret'), 'https://example.test/tra-cuu?plate=AB')
  assert.equal(lookupLink('AB', 'https://user:pass@example.test'), '/tra-cuu?plate=AB')
  assert.equal(lookupLink('AB', 'javascript:alert(1)'), '/tra-cuu?plate=AB')
})
