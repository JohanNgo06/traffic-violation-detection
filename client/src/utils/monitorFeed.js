export const feedLimit = 50
// Giữ 50 khóa đang hiển thị và 9 lượt trước đó phòng khi kết nối lại.
// Không đẩy khóa lặp lên đầu vì có thể làm mất khóa vẫn đang hiển thị.
export const replayLimit = 10 * feedLimit

export function getViolationKey(item) {
  return [
    item.sessionId,
    item.trackId,
    item.violationType,
    item.timestampInVideo,
  ].join('-')
}

export function rememberEvent(keys, key) {
  if (keys.has(key)) return false
  if (keys.size >= replayLimit) keys.delete(keys.values().next().value)
  keys.add(key)
  return true
}
