import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatVnd, getViolationDetails } from '../src/utils/violation.js'

test('reads V2 fields without modifying the event', () => {
  const event = Object.freeze({
    licensePlate: ' 51A-123.45 ',
    fineAmount: 5000000,
    violationCount: 2,
  })
  assert.deepEqual(getViolationDetails(event), {
    plate: '51A-123.45',
    fine: '5.000.000đ',
    repeatCount: 2,
  })
})

test('legacy events have no plate, fine or repeat count', () => {
  const event = { sessionId: 'fixture', trackId: 17, violationType: 'RED_LIGHT' }
  assert.deepEqual(getViolationDetails(event), { plate: null, fine: null, repeatCount: null })
})

test('missing and unknown plates do not suppress a valid zero fine', () => {
  for (const licensePlate of [undefined, null, '', '  ', 'UNKNOWN', ' unknown ', {}, false]) {
    const details = getViolationDetails({ licensePlate, fineAmount: 0 })
    assert.equal(details.plate, null)
    assert.equal(details.fine, '0đ')
  }
})

test('only the supplied count of two or more triggers a repeat badge', () => {
  for (const violationCount of [undefined, null, 0, 1, '1', '', -2, 2.5, '2x', [2], Infinity]) {
    assert.equal(getViolationDetails({ violationCount }).repeatCount, null)
  }
  for (const violationCount of [2, 7, '12']) {
    assert.equal(getViolationDetails({ violationCount }).repeatCount, Number(violationCount))
  }
})

test('formats whole VND amounts and rejects invalid or ambiguous input', () => {
  assert.equal(formatVnd(0), '0đ')
  assert.equal(formatVnd('0'), '0đ')
  assert.equal(formatVnd(' 12345678 '), '12.345.678đ')
  for (const value of [undefined, null, '', ' ', false, [], {}, -1, 1.5, '5.000.000', NaN, Infinity]) {
    assert.equal(formatVnd(value), null)
  }
})
