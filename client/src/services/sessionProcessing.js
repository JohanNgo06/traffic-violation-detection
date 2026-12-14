// Các phản hồi có thể kèm ID ở nhiều cấp. Không chấp nhận ID mâu thuẫn.
export function matchesSession(data, sessionId) {
  return data?.success !== false &&
    (data?.sessionId == null || data.sessionId === sessionId) &&
    (data?.session?._id == null || data.session._id === sessionId)
}

function confirmsSession(data, sessionId) {
  return matchesSession(data, sessionId) &&
    (data?.session?._id === sessionId || data?.sessionId === sessionId)
}

export async function saveAndStart(api, sessionId, roiConfig, signal, currentSessionId) {
  const current = () => !signal.aborted && sessionId && currentSessionId() === sessionId
  if (!current()) return
  const path = `/sessions/${sessionId}`
  const saved = await api.put(`${path}/config`, { roiConfig }, { signal })
  if (!current()) return
  if (!confirmsSession(saved.data, sessionId)) {
    throw new Error('Không xác nhận được cấu hình của phiên này. Chưa gửi lệnh bắt đầu.')
  }

  const { data } = await api.post(`${path}/start`, undefined, { signal })
  if (!current()) return
  if (!confirmsSession(data, sessionId) || typeof data?.streamUrl !== 'string' || !data.streamUrl.trim()) {
    throw new Error('Chưa xác nhận được kết quả khởi chạy. Hãy kiểm tra phiên trước khi thử lại.')
  }
  return data
}

export function writeErrorMessage(error) {
  if (error.isAxiosError && (!error.response || error.response.status >= 500 || error.response.status === 408)) {
    return 'Chưa xác định được kết quả trên máy chủ. Hãy kiểm tra phiên trong Video của tôi trước khi thử lại.'
  }
  return error.message || 'Không thể thực hiện thao tác. Vui lòng kiểm tra lại.'
}
