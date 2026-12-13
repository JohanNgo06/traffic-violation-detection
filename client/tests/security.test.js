import assert from 'node:assert/strict'
import test from 'node:test'
import { serviceUrls } from '../src/api/apiConfig.js'
import axiosClient from '../src/api/axiosClient.js'
import { publicApiClient } from '../src/api/publicApi.js'
import { publicLookupResult } from '../src/services/publicLookup.js'
import { clearAuth, getStoredUser, getToken, saveAuth } from '../src/utils/authStorage.js'
import { monitorEvent, normalizeViolation } from '../src/utils/violation.js'
import { buildViolationWorkbook } from '../src/utils/violationExcel.js'

const api = 'https://backend.example.test/api'
const services = serviceUrls({
  VITE_API_BASE_URL: api,
  VITE_MEDIA_BASE_URL: 'https://media.example.test/',
  VITE_STREAM_BASE_URL: 'https://worker.example.test/',
})

test('F20 accepts ordinary relative and absolute resources with separate service bases', () => {
  assert.equal(services.mediaUrl('/frame?a=1'), 'https://media.example.test/frame?a=1')
  assert.equal(services.streamUrl('stream/a'), 'https://worker.example.test/stream/a')
  const absolute = 'https://images.example.test/file.png?v=1'
  assert.equal(services.mediaUrl(absolute), absolute)
  assert.equal(services.streamUrl(absolute), absolute)
})

test('F20 rejects ambiguous URLs, credentials and external object URLs before rendering', () => {
  for (const url of [
    null, [], {}, 42, 'javascript:void(0)', 'data:text/plain,fixture', 'blob:https://example.test/id',
    '//other.example.test/img', 'https:example.test/img', 'https://@example.test/img',
    'https://user:fixture@example.test/img', 'a\\b', 'img\n.png', 'a?ACCESS_token=fixture',
    '/img?%74oken=fixture', 'img?x=Bearer%20fixture', 'img#Authorization=fixture', 'img?api-key=fixture',
  ]) {
    assert.equal(services.mediaUrl(url), '')
    assert.equal(services.streamUrl(url), '')
  }
})

test('F20 only publishes an explicit public image from the API origin', () => {
  const plate = 'QA-1'
  const photo = publicImageUrl => publicLookupResult({
    licensePlate: plate,
    violations: [{ isPublic: true, violationType: 'RED_LIGHT', publicImageUrl, fullImageUrl: api + '/private' }],
  }, plate, api).records[0].photo
  const image = api + '/public/evidence.jpg'
  assert.equal(photo(image), image)
  for (const url of [
    undefined, '/api/public/evidence.jpg', 'https:backend.example.test/api/public/image',
    'https://media.example.test/api/public/image', api + '/public/abc%00.jpg',
    api + '/public/%252fimage', image + '?v=1', image + '#x', api + '/public/../private',
  ]) assert.equal(photo(url), null)
})

function isolatedAccount(t) {
  const storage = new Map()
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: key => storage.delete(key),
  } })
  t.after(() => {
    clearAuth()
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
  saveAuth('fixture-session', {
    id: 'a', fullName: 'Test', email: 'qa@example.test', role: 'ignored', privateField: 'omit',
  })
  return storage
}

const ok = async config => ({ config, status: 200, data: {} })
function rejected(status) {
  return async config => {
    const response = { config, status, data: { message: 'internal-fixture-value' } }
    throw Object.assign(new Error('server'), { config, response })
  }
}

test('F22 stores only the displayed identity and rejects invalid token data', t => {
  const storage = isolatedAccount(t)
  const profile = { id: 'a', fullName: 'Test' }
  assert.deepEqual(JSON.parse(storage.get('user')), profile)
  assert.deepEqual(getStoredUser(), profile)
  for (const value of ['', null, {}, 'undefined', 'bad\nheader', 'Bearer fixture']) {
    assert.throws(() => saveAuth(value, profile))
  }
  assert.equal(getToken(), 'fixture-session')
  storage.set('user', JSON.stringify({ id: 'a', fullName: {}, role: 'ignored' }))
  assert.deepEqual(getStoredUser(), { id: 'a' })
  storage.set('token', 'null')
  assert.equal(getToken(), null)
})

test('F22 attaches the current Bearer only to the private API, never login or registration', async t => {
  isolatedAccount(t)
  const { config } = await axiosClient.get('/sessions', { adapter: ok })
  assert.equal(config.headers.Authorization, 'Bearer fixture-session')
  for (const url of ['/auth/login', '/auth/register']) {
    const res = await axiosClient.post(url, {}, { adapter: ok, headers: { Authorization: 'fixture' } })
    assert.equal(res.config.headers.Authorization, undefined)
  }
  await assert.rejects(axiosClient.post('/auth/login', {}, { adapter: rejected(401) }), /không chính xác/)
  assert.equal(getToken(), 'fixture-session')
})

test('F22 refuses external destinations and credential parameters before the adapter runs', async t => {
  isolatedAccount(t)
  let calls = 0
  const adapter = async config => { calls++; return ok(config) }
  for (const client of [axiosClient, publicApiClient]) {
    for (const url of ['https://other.example.test/x', '//other.example.test/x', '/x?token=fixture', '/../x']) {
      await assert.rejects(client.get(url, { adapter }), /API không hợp lệ/)
    }
    await assert.rejects(client.get('/x', { adapter, baseURL: 'https://other.example.test' }))
    await assert.rejects(client.get('/x', { adapter, params: { access_token: 'fixture' } }))
  }
  assert.equal(calls, 0)
})

test('F22 public requests drop inherited authorization and 401 never clears private identity', async t => {
  isolatedAccount(t)
  const res = await publicApiClient.get('/public/lookup', {
    adapter: ok, headers: { Authorization: 'fixture' }, withCredentials: true, withXSRFToken: true,
  })
  assert.equal(res.config.headers.Authorization, undefined)
  assert.equal(res.config.withCredentials, false)
  assert.equal(res.config.withXSRFToken, false)
  await assert.rejects(publicApiClient.get('/public/lookup', { adapter: rejected(401) }))
  assert.equal(getToken(), 'fixture-session')
})

test('F22 403 and server errors do not display raw backend messages or end the session', async t => {
  isolatedAccount(t)
  for (const status of [400, 403, 429, 500]) {
    await assert.rejects(axiosClient.get('/sessions', { adapter: rejected(status) }), error =>
      !error.message.includes('internal-fixture-value') && error.response.status === status)
  }
  assert.equal(getToken(), 'fixture-session')
})

test('Monitor only retains fields needed to display and deduplicate a realtime event', () => {
  const item = monitorEvent({
    sessionId: 'a', trackId: {}, vehicleType: [], timestampInVideo: 0,
    violationType: 'RED_LIGHT', cropImageUrl: {}, user: 'private', fineAmount: 0,
  })
  assert.equal(item.trackId, null)
  assert.equal(item.timestampInVideo, 0)
  assert.equal(item.fineAmount, 0)
  assert.equal(item.vehicleType, '')
  assert.equal(item.cropImageUrl, '')
  assert.ok(!Object.hasOwn(item, 'user'))
})

test('Excel writes HTML-like text and reserved object keys as inert string cells', () => {
  const row = normalizeViolation({
    _id: '001', trackId: '0007', licensePlate: '=1+1', vehicleType: 'constructor',
    violationType: '__proto__', fineAmount: 0, sessionId: '<b>fixture</b>', privateField: 'omit',
  })
  const book = buildViolationWorkbook([row], false)
  const sheet = book.Sheets[book.SheetNames[0]]
  for (const [address, value] of Object.entries({
    B2: '=1+1', C2: '0007', D2: 'constructor', E2: '__proto__', H2: '<b>fixture</b>',
  })) {
    assert.equal(sheet[address].t, 's')
    assert.equal(sheet[address].v, value)
    assert.equal(sheet[address].f, undefined)
  }
  assert.equal(sheet.G2.t, 'n')
  assert.ok(!JSON.stringify(book).includes('omit'))
})
