import assert from 'node:assert/strict'
import test from 'node:test'
import axiosClient from '../src/api/axiosClient.js'
import { clearAuth, getStoredUser, saveAuth } from '../src/utils/authStorage.js'
import { saveAndStart, writeErrorMessage } from '../src/services/sessionProcessing.js'
import { stopConfirmed } from '../src/services/monitorService.js'
import {
  loadDashboardRows, readDashboardViolations, vehicleDistribution,
} from '../src/services/dashboardData.js'

function isolatedAuth(t) {
  const values = new Map()
  const redirects = []
  const globals = {
    localStorage: {
      setItem: (key, value) => values.set(key, value),
      getItem: key => values.get(key) ?? null,
      removeItem: key => values.delete(key),
    },
    window: { location: { pathname: '/dashboard', assign: path => redirects.push(path) } },
  }
  const previous = Object.getOwnPropertyDescriptors(globalThis)
  t.after(() => {
    clearAuth()
    for (const key of Object.keys(globals)) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key])
      else Reflect.deleteProperty(globalThis, key)
    }
  })
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { value, configurable: true })
  }
  return redirects
}

// Kiểm tra cả đường phản hồi không được transport hủy (POST xác thực).
function deferredRequest(method = 'get') {
  const gate = Promise.withResolvers()
  let sent
  const adapter = async config => {
    sent = config
    const status = await gate.promise
    const response = { config, status, data: {} }
    if (status === 401) throw Object.assign(new Error('Expired'), { config, response })
    return response
  }
  const result = method === 'get'
    ? axiosClient.get('/sessions', { adapter })
    : axiosClient.post('/auth/login', {}, { adapter })
  return { result, finish: gate.resolve, signal: sent.signal }
}

test('F03 old reads and late 401s cannot replace or clear the next login, even with the same token', async t => {
  const redirects = isolatedAuth(t)
  for (const id of ['b', 'a']) {
    saveAuth('fixture-a', { id: 'a' })
    const read = deferredRequest()
    const failure = deferredRequest('post')
    const success = deferredRequest('post')
    clearAuth()
    saveAuth('fixture-' + id, { id })
    assert.equal(read.signal.aborted, true)
    read.finish(401)
    failure.finish(401)
    success.finish(200)
    for (const req of [read, failure, success]) {
      await assert.rejects(req.result, { code: 'ERR_CANCELED' })
    }
    assert.deepEqual(getStoredUser(), { id })
    assert.ok(localStorage.getItem('token') === 'fixture-' + id)
    assert.deepEqual(redirects, [])
  }
})

test('F03 concurrent active 401s clear the current login and redirect once', async t => {
  const redirects = isolatedAuth(t)
  saveAuth('fixture', { id: 'a' })
  const requests = [deferredRequest(), deferredRequest()]
  for (const req of requests) req.finish(401)
  const results = await Promise.allSettled(requests.map(req => req.result))
  assert.ok(results.every(result => result.status === 'rejected'))
  assert.equal(getStoredUser(), null)
  assert.equal(localStorage.getItem('token'), null)
  assert.deepEqual(redirects, ['/login'])
})

const saved = { data: { session: { _id: 'a' } } }
const started = { data: { ...saved.data, streamUrl: '/stream/a' } }

test('F05 save and start use the original session, ROI envelope and operation signal', async t => {
  const api = { put: t.mock.fn(async () => saved), post: t.mock.fn(async () => started) }
  const { signal } = new AbortController()
  const roiConfig = { lanes: [] }
  const data = await saveAndStart(api, 'a', roiConfig, signal, () => 'a')
  assert.deepEqual(api.put.mock.calls[0].arguments, ['/sessions/a/config', { roiConfig }, { signal }])
  assert.deepEqual(api.post.mock.calls[0].arguments, ['/sessions/a/start', undefined, { signal }])
  assert.equal(data, started.data)
})

test('F05 leaving, switching sessions or aborting during PUT prevents a later start', async t => {
  for (const cause of ['left', 'changed', 'cancelled']) {
    const op = new AbortController()
    const gate = Promise.withResolvers()
    let current = cause === 'left' ? 'b' : 'a'
    const api = { put: t.mock.fn(() => gate.promise), post: t.mock.fn() }
    const result = saveAndStart(api, 'a', {}, op.signal, () => current)
    if (cause === 'changed') current = 'b'
    if (cause === 'cancelled') op.abort()
    gate.resolve(saved)
    assert.equal(await result, undefined)
    assert.equal(api.put.mock.callCount(), cause === 'left' ? 0 : 1)
    assert.equal(api.post.mock.callCount(), 0)
  }
})

test('F05 failed or unconfirmed PUT does not start a worker or retry automatically', async t => {
  const post = t.mock.fn()
  const { signal } = new AbortController()
  for (const data of [null, {}, { sessionId: 'b' }, { ...saved.data, success: false }]) {
    const put = async () => ({ data })
    await assert.rejects(saveAndStart({ put, post }, 'a', {}, signal, () => 'a'), /Chưa gửi/)
  }
  const put = t.mock.fn(async () => { throw new Error('offline') })
  await assert.rejects(saveAndStart({ put, post }, 'a', {}, signal, () => 'a'), /offline/)
  assert.equal(put.mock.callCount(), 1)
  assert.equal(post.mock.callCount(), 0)
  assert.match(writeErrorMessage({ isAxiosError: true }), /Chưa xác định/)
})

test('F05 a late or mismatched start response cannot supply navigation data', async () => {
  const op = new AbortController()
  const api = { put: async () => saved, post: async () => ({ data: { ...started.data, sessionId: 'b' } }) }
  await assert.rejects(saveAndStart(api, 'a', {}, op.signal, () => 'a'), /Chưa xác nhận/)
  api.post = async () => { op.abort(); return started }
  assert.equal(await saveAndStart(api, 'a', {}, op.signal, () => 'a'), undefined)
})

test('F06/F07 stop accepts pending for the right session and rejects mismatches and failures', () => {
  const stop = { session: { _id: 'a', status: 'pending' }, workerResponse: { sessionId: 'a' } }
  assert.equal(stopConfirmed(stop, 'a'), true)
  assert.equal(stopConfirmed({ success: true, mock: true }, 'a'), true)
  assert.equal(stopConfirmed(stop, 'b'), false)
  for (const data of [
    null, {}, { ...stop, success: false }, { ...stop, workerResponse: { sessionId: 'b' } },
    { ...stop, workerResponse: { success: false } }, { session: { _id: 'a', status: 'processing' } },
  ]) assert.equal(stopConfirmed(data, 'a'), false)
})

test('F08 aliases share one group, missing or unknown types stay visible, bad rows stay excluded', () => {
  const rows = ['motorcycle', 'motorbike', 'truck', 'bus', 'car', 'other', undefined]
    .map(vehicleType => Object.freeze({ vehicleType, violationType: 'RED_LIGHT' }))
  const { items, skipped } = readDashboardViolations([null, ...rows, false])
  assert.equal(skipped, 2)
  assert.deepEqual(vehicleDistribution(items).map(({ type, value }) => [type, value]), [
    ['motorbike', 2], ['car', 1], ['truck', 1], ['bus', 1], ['unknown', 2],
  ])
})

test('F08 legacy arrays, full collections and actual empty pages remain valid', async () => {
  const rows = [{ _id: 'a' }]
  for (const data of [rows, { sessions: rows }, { sessions: rows, total: 1 }]) {
    assert.deepEqual(await loadDashboardRows(async () => data, 'sessions'), rows)
  }
  const empty = { violations: [], pagination: { page: 1, totalPages: 0, total: 0 } }
  assert.deepEqual(await loadDashboardRows(async () => empty, 'violations'), [])
})

test('F08 reads every numbered page of either collection exactly once', async () => {
  for (const key of ['violations', 'sessions']) {
    const calls = []
    const request = async params => {
      calls.push(params)
      const page = params.page ?? 1
      const meta = { total: 3, page, totalPages: 3, limit: 1, hasNextPage: page < 3 }
      return { [key]: [{ _id: String(page) }], ...(key === 'sessions' ? meta : { pagination: meta }) }
    }
    const rows = await loadDashboardRows(request, key)
    assert.deepEqual(rows.map(row => row._id), ['1', '2', '3'])
    assert.deepEqual(calls, [{}, { page: 2 }, { page: 3 }])
  }
})

test('F08 inadequate or contradictory metadata cannot be treated as a complete result', async () => {
  for (const fields of [
    { total: 20 }, { total: null }, { pagination: { page: 1, limit: 1 } }, { hasMore: true },
    { hasNext: true }, { nextCursor: 'next' }, { page: 1, total: 51, totalPages: 51 },
    { total: 1, pagination: { total: 3 } }, { pagination: { total: null } },
    { page: 2, total: 1 }, { page: 1, currentPage: 2 }, { pageSize: 1, limit: 2, total: 1 },
    { page: 1, total: 2, totalPages: 2, nextPage: null }, { totalPages: 2 },
  ]) {
    const request = async () => ({ violations: [{ _id: 'a' }], ...fields })
    await assert.rejects(loadDashboardRows(request, 'violations'), /chưa đầy đủ/)
  }
})

test('F08 page errors, repeated IDs, inconsistent totals, non-progress and cancellation discard partial data', async () => {
  const first = { total: 2, page: 1, totalPages: 2, sessions: [{ _id: 'a' }] }
  const next = { ...first, page: 2, sessions: [{ _id: 'b' }] }
  for (const second of [null, first, { ...next, total: 3 }, { ...first, page: 2 }, { ...next, sessions: [] }]) {
    const request = async ({ page }) => {
      if (!page) return first
      if (!second) throw new Error('offline')
      return second
    }
    await assert.rejects(loadDashboardRows(request, 'sessions'), /chưa đầy đủ|offline/)
  }
  const op = new AbortController()
  const request = async () => { op.abort(); return first }
  await assert.rejects(loadDashboardRows(request, 'sessions', op.signal), { name: 'AbortError' })
})
