import assert from 'node:assert/strict'
import test from 'node:test'
import { isMockMode, resolveMockMode } from '../src/api/apiConfig.js'
import axiosClient from '../src/api/axiosClient.js'
import { updateFineRule } from '../src/api/fineRuleApi.js'
import { updateViolation } from '../src/api/violationApi.js'
import { readDashboardViolations, readSessions } from '../src/services/dashboardData.js'

test('only an explicit false environment string enables real writes', () => {
  for (const value of ['false', 'FALSE', 'False']) assert.equal(resolveMockMode(value), false)
  for (const value of [undefined, null, '', 'true', '0', 'off', ' false ', 'invalid', false, 0]) {
    assert.equal(resolveMockMode(value), true)
  }
})

test('mock safety guard rejects all business writes before any transport runs', async t => {
  // Node runs without Vite environment injection. Keep the transport isolated even on regression.
  assert.equal(isMockMode, true)
  const original = axiosClient.defaults.adapter
  t.after(() => { axiosClient.defaults.adapter = original })
  const adapter = t.mock.fn(async () => ({ status: 200, data: {} }))
  axiosClient.defaults.adapter = adapter

  const calls = [
    () => axiosClient.post('/sessions/upload', new FormData()),
    () => axiosClient.put('/sessions/fixture/config', { roiConfig: {} }),
    () => axiosClient.post('/sessions/fixture/start'),
    () => axiosClient.post('/sessions/fixture/stop'),
    () => axiosClient.delete('/sessions/fixture'),
    () => updateViolation('fixture', { reviewStatus: 'VERIFIED' }),
    () => updateFineRule('fixture', {}),
    () => axiosClient.post('/auth/login/other'),
    () => axiosClient.delete('/auth/register'),
  ]
  for (const call of calls) await assert.rejects(call, /Chế độ mô phỏng/)
  assert.equal(adapter.mock.callCount(), 0)
})

test('invalid envelopes and lists with no usable records are not empty successes', () => {
  for (const [key, read] of [['violations', readDashboardViolations], ['sessions', readSessions]]) {
    for (const value of [null, undefined, 0, false, {}, 'bad']) {
      assert.throws(() => read(value), /chưa đầy đủ/)
      assert.throws(() => read({ [key]: value }), /chưa đầy đủ/)
      assert.throws(() => read({ [key]: [value] }), /chưa đầy đủ/)
    }
    assert.throws(() => read({ success: false, [key]: [] }), /chưa đầy đủ/)
    assert.deepEqual(read({ [key]: [] }), { items: [], skipped: 0 })
    assert.deepEqual(read([]), { items: [], skipped: 0 })
  }
})

test('dashboard isolates malformed rows without changing valid event codes', () => {
  const old = { vehicleType: 'motorcycle', violationType: 'RED_LIGHT' }
  const v2 = { vehicleType: 'truck', violationType: 'WRONG_WAY', fineAmount: 0 }
  const invalid = [
    null, undefined, false, 42, 'text', [], {},
    { ...old, vehicleType: {} }, { ...v2, violationType: null }, { ...v2, violationType: 'toString' },
  ]
  const result = readDashboardViolations({ violations: [old, ...invalid, v2] })
  assert.deepEqual(result, { items: [old, v2], skipped: invalid.length })
})

test('only sessions with usable identifiers can reach card actions', () => {
  const valid = { _id: 'mock-session-001', title: 'Fixture', firstFrameUrl: 42 }
  const invalid = [null, undefined, false, 42, 'text', [], {}, ...[
    null, '', ' ', [], {}, true, '..', 'a/b', 'a?b',
  ].map(_id => ({ _id }))]
  assert.deepEqual(readSessions([valid, ...invalid]), { items: [valid], skipped: invalid.length })
})
