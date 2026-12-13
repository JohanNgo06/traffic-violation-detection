// Mỗi lần đăng nhập có tín hiệu riêng, kể cả khi máy chủ cấp lại cùng JWT.
let session = new AbortController()

export function authSignal() {
  return session.signal
}

function rotateSession() {
  const previous = session
  session = new AbortController()
  previous.abort()
}

// Kiểm tra định dạng để dùng làm header. Chữ ký và quyền do máy chủ kiểm tra.
function usableToken(value) {
  return typeof value === 'string' && !/^(?:null|undefined)$/i.test(value) &&
    /^[A-Za-z0-9._~+/-]+=*$/.test(value)
}

export function getToken() {
  const token = localStorage.getItem('token')
  return usableToken(token) ? token : null
}

// Chỉ giữ hai trường dùng cho phòng Socket.IO và tên hiển thị.
function account(user) {
  const id = user?.id
  if (!(typeof id === 'string' && id.trim()) && !Number.isSafeInteger(id)) return null
  const fullName = typeof user.fullName === 'string' ? user.fullName.trim() : ''
  return fullName ? { id, fullName } : { id }
}

export function saveAuth(token, user) {
  const profile = account(user)
  if (!usableToken(token) || !profile) throw new Error('Dữ liệu đăng nhập trả về không hợp lệ.')
  localStorage.setItem('user', JSON.stringify(profile))
  localStorage.setItem('token', token)
  rotateSession()
}

export function getStoredUser() {
  try {
    return account(JSON.parse(localStorage.getItem('user')))
  } catch {
    return null
  }
}

export function clearAuth() {
  localStorage.removeItem('token')
  localStorage.removeItem('user')
  rotateSession()
}
