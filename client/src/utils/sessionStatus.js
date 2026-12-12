const SESSION_STATUS_LABELS = {
  pending: 'Chờ xử lý',
  processing: 'Đang xử lý',
  completed: 'Hoàn tất',
  stopped: 'Đã dừng',
  unknown: 'Chưa xác định',
}

export function normalizeSessionStatus(value) {
  const status = typeof value === 'string' ? value.trim().toLowerCase() : ''

  switch (status) {
    case 'pending':
    case 'processing':
    case 'completed':
    case 'stopped':
      return status
    case 'analyzing':
      return 'processing'
    default:
      return 'unknown'
  }
}

export function getSessionStatusLabel(value) {
  return SESSION_STATUS_LABELS[normalizeSessionStatus(value)]
}
