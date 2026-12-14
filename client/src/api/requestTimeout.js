// Giới hạn cho mỗi lần gửi, kể cả từng trang. Không tự gửi lại khi hết hạn.
export function requestTimeout(method, path) {
  if (method === 'get') return 15_000
  if (method === 'post' && path === '/sessions/upload') return 30 * 60_000
  if (method === 'post' && path.endsWith('/start')) return 60_000
  return 20_000
}
