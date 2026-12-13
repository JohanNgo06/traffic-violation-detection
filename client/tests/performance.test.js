import test from 'node:test'
import assert from 'node:assert/strict'
import { requestTimeout } from '../src/api/requestTimeout.js'
import { feedLimit, getViolationKey, rememberEvent, replayLimit } from '../src/utils/monitorFeed.js'
import { checkImages, imageLabel } from '../src/utils/reportImages.js'
import { eventTime } from '../src/utils/eventTime.js'
import { vehicleCode, violationLabels, violationTones } from '../src/utils/violation.js'
import { violationCounts } from '../src/services/dashboardData.js'
import { saveFineRule } from '../src/services/fineRuleData.js'

test('F18 ten thousand alerts retain one bounded replay window including every visible key', () => {
  const keys = new Set()
  for (let i = 0; i < 10000; i++) {
    assert.equal(rememberEvent(keys, String(i)), true)
    assert.equal(rememberEvent(keys, String(i)), false)
    if (i >= replayLimit) assert.equal(rememberEvent(keys, String(i - replayLimit + 1)), false)
    assert.equal(keys.size, Math.min(i + 1, replayLimit))
  }
  assert.equal(feedLimit, 50)
  for (let i = 10000 - feedLimit; i < 10000; i++) assert.ok(keys.has(String(i)))
  assert.ok(rememberEvent(keys, '0'))
  assert.equal(keys.size, replayLimit)
})

test('F18 monitor loads of 155, 1000 and 10000 events keep the same 500-key replay limit', () => {
  for (const total of [155, 1000, 10000]) {
    const keys = new Set()
    for (let i = 0; i < total; i++) {
      const key = `session-A-track-${i}-RED_LIGHT-${i}`
      assert.equal(rememberEvent(keys, key), true)
      assert.equal(rememberEvent(keys, key), false)
      assert.ok(keys.size <= replayLimit)
    }
    assert.equal(keys.size, Math.min(total, replayLimit))
  }
})

test('F18 different offences and late events on one track remain distinct', () => {
  const row = { sessionId: 'A', trackId: 0, violationType: 'SPEEDING', timestampInVideo: 8 }
  const keys = new Set()
  for (const diff of [{}, { sessionId: 'B' }, { violationType: 'RED_LIGHT' }, { timestampInVideo: 0 }]) {
    assert.ok(rememberEvent(keys, getViolationKey({ ...row, ...diff })))
  }
  assert.equal(rememberEvent(keys, getViolationKey(row)), false)
})

test('F19 each request has a finite budget with more time for start and video transfer', () => {
  const read = requestTimeout('get', '/sessions')
  const start = requestTimeout('post', '/sessions/a/start')
  assert.ok(read > 0)
  for (const [method, path] of [['put', '/sessions/a/config'], ['delete', '/sessions/a'],
    ['patch', '/violations/a'], ['put', '/fine-rules/a'], ['post', '/sessions/a/stop']]) {
    const ms = requestTimeout(method, path)
    assert.ok(ms >= read && ms < start)
  }
  const upload = requestTimeout('post', '/sessions/upload')
  assert.ok(Number.isFinite(upload) && upload > start)
})

test('F19 leaving during an acknowledged PUT prevents its follow-up GET and a second write', async () => {
  const controller = new AbortController()
  const rule = { id: '1', vehicleType: 'car', violationType: 'SPEEDING',
    minFine: 0, maxFine: 100, defaultFine: 20, decreeClause: 'A' }
  let writes = 0
  let reads = 0
  await assert.rejects(saveFineRule(rule, { minFine: '0', maxFine: '100', defaultFine: '21', decreeClause: 'A' },
    { rules: [rule] }, async () => {
      writes++
      controller.abort()
      return { success: true }
    }, () => { reads++ }, controller.signal), { name: 'AbortError' })
  assert.equal(writes, 1)
  assert.equal(reads, 0)
})

const valid = { naturalWidth: 1920, naturalHeight: 1080, decode: async () => {} }
const hanging = { decode: () => new Promise(() => {}) }

test('F20 missing, broken and zero-width images are identified by offence and position', async () => {
  const failed = await checkImages([valid, null, { decode: async () => { throw new Error() } },
    { ...valid, naturalWidth: 0 }], new AbortController().signal)
  assert.deepEqual(failed, new Set([1, 2, 3]))
  assert.equal(imageLabel(2), 'Hành vi 2 · Ảnh toàn cảnh')
  assert.equal(imageLabel(3), 'Hành vi 2 · Ảnh phương tiện')
})

test('F20 a stalled decode expires, late completion cannot change the outcome and retry is independent', async () => {
  let release
  const delayed = { ...valid, decode: () => new Promise(resolve => { release = resolve }) }
  const signal = new AbortController().signal
  const failed = await checkImages([valid, delayed, hanging], signal, 10)
  release()
  assert.equal((await checkImages([valid, valid, valid], signal)).size, 0)
  assert.deepEqual(failed, new Set([1, 2]))
})

test('F20 abort ends pending image work without waiting for the timer', async () => {
  const controller = new AbortController()
  const pending = checkImages([hanging], controller.signal)
  controller.abort()
  assert.deepEqual(await pending, new Set([0]))
  assert.deepEqual(await checkImages([valid], controller.signal), new Set([0]))
})

test('F23 real time with no zone does not imply an epoch and date-only is opt-in', () => {
  assert.equal(eventTime('2026-12-11'), null)
  assert.deepEqual(eventTime('2026-12-11', true), { label: '11/12/2026', epoch: null })
  assert.deepEqual(eventTime('2026-12-11 00:00'), { label: '00:00 11/12/2026', epoch: null })
  assert.equal(eventTime('2026-12-11T00:00:00Z').epoch, Date.UTC(2026, 11, 11))
  assert.equal(eventTime('2026-02-31 05:00'), null)
  assert.equal(eventTime(0), null)
})

test('F23 shared aliases, dashboard counts and tones cover the same four codes', () => {
  assert.equal(vehicleCode(' motorcycle '), vehicleCode('motorbike'))
  assert.equal(vehicleCode(null), '')
  assert.deepEqual(Object.keys(violationLabels), Object.keys(violationTones))
  assert.deepEqual(Object.values(violationTones), ['red', 'orange', 'purple', 'yellow'])
  const rows = [...Object.keys(violationLabels), 'WRONG_LANE'].map(violationType => ({ violationType }))
  assert.deepEqual({ ...violationCounts(rows) }, { RED_LIGHT: 1, WRONG_LANE: 2, WRONG_WAY: 1, SPEEDING: 1 })
})
