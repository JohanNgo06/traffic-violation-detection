// Chỉ giá trị "false" tường minh mới cho phép ghi dữ liệu nghiệp vụ thật.
export function resolveMockMode(value) {
  return typeof value !== 'string' || value.toLowerCase() !== 'false'
}

export const isMockMode = resolveMockMode(import.meta.env?.VITE_USE_MOCK_API)

export function webUrl(input, base) {
  if (typeof input !== 'string' || !input.trim() || /[\\\p{Cc}]/u.test(input)) return null
  const value = input.trim()
  if (value.startsWith('//') || /^https?:\/\/[^/?#]*@/i.test(value) ||
      (/^[^/?#]*:/.test(value) && !/^https?:\/\/[^/]/i.test(value))) return null
  try {
    const url = new URL(value, base)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null
    return url
  } catch {
    return null
  }
}

function serviceBase(value, origin) {
  if (typeof value !== 'string' || !/^(?:https?:\/\/|\/)/i.test(value.trim())) return ''
  const url = webUrl(value, origin)
  if (!url || url.search || url.hash) return ''
  return url.origin + url.pathname.replace(/\/+/g, '/').replace(/\/$/, '')
}

// Tránh truyền thông tin xác thực qua URL ảnh, stream hoặc fragment.
// Các tham số thông thường (ví dụ phiên bản ảnh) vẫn được giữ nguyên.
function credentialName(key) {
  return /^(?:authorization|auth|bearer|(?:access|refresh|id)?token|jwt|password|apikey)$/i.test(
    key.replace(/[-_\s]/g, ''),
  )
}

function credentialParams(params) {
  for (const [name, value] of params) {
    if (credentialName(name) || /^\s*Bearer\s+/i.test(value)) return true
  }
  return false
}

function resource(path, base) {
  if (typeof path !== 'string' || /\p{Cc}/u.test(path)) return ''
  let value = path.trim()
  if (base && !value.startsWith('/') && !/^https?:/i.test(value)) {
    const prefix = new URL(base).pathname.slice(1)
    if (prefix && value.startsWith(prefix + '/')) value = '/' + value
  }
  const url = webUrl(value, base ? base + '/' : undefined)
  if (!url || credentialParams(url.searchParams) || credentialParams(new URLSearchParams(url.hash.slice(1)))) {
    return ''
  }
  return url.href
}

export function publicOrigin(value) {
  const url = webUrl(value)
  if (!url || /^(?:localhost|.*\.localhost|127(?:\.\d+){3}|0\.0\.0\.0|\[::1\])\.?$/i.test(url.hostname)) return ''
  return url.origin
}

const localApi = import.meta.env?.PROD ? '' : 'http://localhost:5000/api'
const localWorker = import.meta.env?.PROD ? '' : 'http://localhost:8000'

export function serviceUrls(env, origin) {
  const development = env.DEV === true
  const api = serviceBase(env.VITE_API_BASE_URL || (development ? localApi : ''), origin)
  const backend = api ? new URL(api).origin : ''
  // Socket.IO và tệp tĩnh do Backend phục vụ. Worker có địa chỉ độc lập.
  const socket = serviceBase(env.VITE_SOCKET_URL || backend, origin)
  const media = serviceBase(env.VITE_MEDIA_BASE_URL || backend, origin)
  const stream = serviceBase(env.VITE_STREAM_BASE_URL || (development ? localWorker : ''), origin)
  return {
    api,
    socket: socket ? new URL(socket).origin : '',
    publicBase: publicOrigin(env.VITE_PUBLIC_BASE_URL),
    mediaUrl: path => resource(path, media),
    streamUrl(path, sessionId) {
      if (path != null && path !== '') return resource(path, stream)
      if (!stream || !sessionId) return ''
      return resource('stream/' + encodeURIComponent(sessionId), stream)
    },
  }
}

export const services = serviceUrls({
  DEV: import.meta.env?.DEV ?? true,
  VITE_API_BASE_URL: import.meta.env?.VITE_API_BASE_URL,
  VITE_SOCKET_URL: import.meta.env?.VITE_SOCKET_URL,
  VITE_STREAM_BASE_URL: import.meta.env?.VITE_STREAM_BASE_URL,
  VITE_MEDIA_BASE_URL: import.meta.env?.VITE_MEDIA_BASE_URL,
  VITE_PUBLIC_BASE_URL: import.meta.env?.VITE_PUBLIC_BASE_URL,
}, globalThis.location?.origin)
export const API_BASE_URL = services.api

export function requireApi(config) {
  if (!API_BASE_URL) throw new Error('Chưa cấu hình địa chỉ API hợp lệ. Vui lòng kiểm tra VITE_API_BASE_URL.')
  // Các wrapper chỉ nhận đường dẫn nội bộ và truyền query bằng params.
  const path = config.url
  if (config.baseURL !== API_BASE_URL || config.auth || typeof path !== 'string' ||
      !path.startsWith('/') || path.startsWith('//') || /[\\?#\p{Cc}]/u.test(path) ||
      path.split('/').some(part => /^(?:\.|%2e){1,2}$/i.test(part)) ||
      (config.params && credentialParams(new URLSearchParams(config.params)))) {
    throw new Error('Địa chỉ yêu cầu API không hợp lệ.')
  }
  return config
}
