import test from 'node:test'
import assert from 'node:assert/strict'
import { loadVehicleHistory, loadVehicles, plateKey } from '../src/services/vehicleData.js'

const car = {
  licensePlate: ' 51a-123.45 ', vehicleType: 'car', violationCount: 3, totalFineAmount: 5000000,
  lastViolationAt: '2026-03-01T19:23:00Z',
}
const plate = '51A-123.45'
const red = { _id: 'a', sessionId: 's1', violationType: 'RED_LIGHT', timestampInVideo: 99, trackId: 0 }
const lane = { _id: 'b', sessionId: 's2', violationType: 'WRONG_LANE', timestampInVideo: 0 }

test('only repeat vehicles are included, across all pages, including zero fines', async () => {
  const calls = []
  const { rows, totals } = await loadVehicles(async ({ page = 1 }) => {
    calls.push(page)
    const vehicles = page === 1 ? [car, { ...car, violationCount: 1 }]
      : [{ licensePlate: '30B', violationCount: '12', totalFineAmount: '0' }]
    return { vehicles, pagination: { page, total: 3, totalPages: 2 } }
  })
  assert.deepEqual(calls, [1, 2])
  assert.deepEqual(rows.map(row => [row.plate, row.count, row.fine]), [['30B', 12, 0], [plate, 3, 5000000]])
  assert.deepEqual(totals, { vehicles: 2, violations: 15, fine: 5000000 })
  assert.equal(plateKey(' 51 a 1-2.345 '), plateKey(plate))
  assert.equal(plateKey(null), '')
  assert.match(rows[1].last.label, /02:23/)
  assert.match(rows[1].last.label, /02\/03\/2026/)
})

test('missing fines stay unknown and do not hide other verified totals', async () => {
  const { rows, totals } = await loadVehicles(async () => [
    { ...car, totalFineAmount: null, lastViolationAt: '2026-02-29T04:15:10Z' },
  ])
  assert.equal(rows[0].fine, null)
  assert.equal(rows[0].last, null)
  assert.deepEqual(totals, { vehicles: 1, violations: 3, fine: null })
})

test('unknown plates remain separate and ambiguous records prevent aggregate claims', async () => {
  const { rows, totals, incomplete } = await loadVehicles(async () => [
    { licensePlate: ' unknown ', violationCount: 2 }, { violationCount: 4 },
    ...[null, 1.5, '5.2', -1, true].map(violationCount => ({ ...car, violationCount })),
  ])
  assert.deepEqual(rows.map(row => [row.plate, row.count]), [[null, 4], [null, 2]])
  assert.equal(incomplete, true)
  assert.equal(totals, null)
  assert.equal((await loadVehicles(async () => [car, { ...car, licensePlate: '51A 12345' }])).totals, null)
  assert.deepEqual(await loadVehicles(async () => []), { rows: [], totals: null, incomplete: false })
})

test('rejects unsupported or incomplete pagination and failed responses', async () => {
  for (const meta of [{ page: 1 }, { pageSize: 1 }, { nextCursor: 'x' }, { success: false }, { total: 2, totalPages: 1 }]) {
    await assert.rejects(loadVehicles(async () => ({ vehicles: [car], ...meta })))
  }
  await assert.rejects(loadVehicles(async () => ({ vehicles: [{ ...car, _id: '1' }], total: 2 })))
  let requests = 0
  await assert.rejects(loadVehicles(async () => ({ vehicles: [car], hasMore: ++requests < 4 })))
  assert.equal(requests, 2)
  for (const status of [403, 404, 500]) {
    const error = { response: { status } }
    await assert.rejects(loadVehicles(async () => { throw error }), e => e === error)
  }
})

test('history is fetched across sessions and sorted by absolute occurrence time only', async () => {
  const calls = []
  const data = await loadVehicleHistory(async (value, { page = 1 }) => {
    calls.push([value, page])
    const item = page === 1 ? { ...red, occurredAt: '2026-03-03T15:15:00+07:00' }
      : { ...lane, occurredAt: '2026-03-03T10:00:00Z', fineAmount: 0, reviewStatus: 'VERIFIED' }
    return { vehicle: car, violations: [item], page, hasMore: page === 1 }
  }, plate)
  assert.deepEqual(calls, [[plate, 1], [plate, 2]])
  assert.equal(data.summary.count, 3)
  assert.equal(data.summary.fine, 5000000)
  assert.equal(data.ordered, true)
  assert.deepEqual(data.history.map(item => item.sessionId), ['s2', 's1'])
  assert.equal(data.history[0].fineAmount, 0)
  assert.equal(data.history[0].reviewStatus, 'VERIFIED')
  assert.equal(data.history[1].trackId, '0')
})

test('missing time or zone preserves server order, ignoring video offsets and record creation', async () => {
  for (const occurredAt of [undefined, 120, '2026-02-30T12:00Z', '2026-05-02T12:00']) {
    const { history, ordered, summary } = await loadVehicleHistory(async () => [
      { ...lane, occurredAt, createdAt: car.lastViolationAt }, { ...red, occurredAt: car.lastViolationAt },
    ], plate)
    assert.equal(ordered, false)
    assert.deepEqual(history.map(item => item.timestampInVideo), [0, 99])
    assert.equal(history[0].time?.epoch ?? null, null)
    assert.deepEqual(summary, {})
  }
})

test('rejects unknown or mismatched identities and stops pagination after cancellation', async () => {
  let called = 0
  await assert.rejects(loadVehicleHistory(async () => { called++ }, 'UNKNOWN'))
  assert.equal(called, 0)
  await assert.rejects(loadVehicleHistory(async () => ({ licensePlate: '30B', violations: [] }), plate))
  await assert.rejects(loadVehicleHistory(async () => [{ ...red, licensePlate: '30B' }], plate))
  const controller = new AbortController()
  await assert.rejects(loadVehicleHistory(async (value, params, signal) => {
    assert.equal(value, plate)
    assert.deepEqual(params, {})
    assert.equal(signal, controller.signal)
    called++
    controller.abort()
    return { violations: [red], total: 2 }
  }, plate, controller.signal), { name: 'AbortError' })
  assert.equal(called, 1)
})
