import axiosClient from '../api/axiosClient.js'
import { isMockMode } from '../api/apiConfig.js'
import { loadDashboardRows, readDashboardViolations, readSessions } from './dashboardData.js'

export { isMockMode }

const mockSessions = [
  {
    _id: 'mock-session-001',
    title: 'Camera Ngã tư Nguyễn Huệ',
    firstFrameUrl: '/mock/evidence-placeholder.svg',
    createdAt: '2026-11-29T08:30:00.000Z',
    status: 'analyzing',
  },
  {
    _id: 'mock-session-002',
    title: 'Camera Cầu Sông Hàn',
    firstFrameUrl: '/mock/evidence-placeholder.svg',
    createdAt: '2026-11-28T15:10:00.000Z',
    status: 'completed',
  },
  {
    _id: 'mock-session-003',
    title: 'Camera QL1A',
    firstFrameUrl: '/mock/evidence-placeholder.svg',
    createdAt: '2026-11-27T09:45:00.000Z',
    status: 'stopped',
  },
]

const mockViolations = [
  { sessionId: 'mock-session-001', trackId: 'TRACK_001', vehicleType: 'motorbike', violationType: 'RED_LIGHT', timestampInVideo: 10.5, fullImageUrl: '', cropImageUrl: '' },
  { sessionId: 'mock-session-001', trackId: 'TRACK_002', vehicleType: 'car', violationType: 'WRONG_LANE', timestampInVideo: 18.2, fullImageUrl: '', cropImageUrl: '' },
  { sessionId: 'mock-session-001', trackId: 'TRACK_003', vehicleType: 'truck', violationType: 'WRONG_WAY', timestampInVideo: 24.7, fullImageUrl: '', cropImageUrl: '' },
  { sessionId: 'mock-session-001', trackId: 'TRACK_004', vehicleType: 'bus', violationType: 'SPEEDING', timestampInVideo: 31.4, fullImageUrl: '', cropImageUrl: '' },
  { sessionId: 'mock-session-002', trackId: 'TRACK_005', vehicleType: 'motorbike', violationType: 'RED_LIGHT', timestampInVideo: 42.0, fullImageUrl: '', cropImageUrl: '' },
  { sessionId: 'mock-session-002', trackId: 'TRACK_006', vehicleType: 'car', violationType: 'SPEEDING', timestampInVideo: 55.3, fullImageUrl: '', cropImageUrl: '' },
  { sessionId: 'mock-session-003', trackId: 'TRACK_007', vehicleType: 'truck', violationType: 'WRONG_LANE', timestampInVideo: 63.1, fullImageUrl: '', cropImageUrl: '' },
  { sessionId: 'mock-session-003', trackId: 'TRACK_008', vehicleType: 'bus', violationType: 'WRONG_WAY', timestampInVideo: 70.8, fullImageUrl: '', cropImageUrl: '' },
]

async function getSessionsPage(params, signal) {
  if (isMockMode) {
    await new Promise((resolve) => setTimeout(resolve, 450))
    return mockSessions.map((item) => ({ ...item }))
  }
  const { data } = await axiosClient.get('/sessions', { params, signal })
  return data
}

export async function getSessions(signal) {
  return readSessions(await getSessionsPage({}, signal))
}

export async function getDashboardData(signal) {
  // Khi một nhánh lỗi, dừng cả nhánh còn lại, kể cả khi đang lấy trang kế tiếp.
  const requests = new AbortController()
  const cancel = () => requests.abort()
  signal?.throwIfAborted()
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    const [sessions, violations] = await Promise.all([
      loadDashboardRows(getSessionsPage, 'sessions', requests.signal),
      loadDashboardRows(getViolationsPage, 'violations', requests.signal),
    ])
    return [readSessions(sessions), readDashboardViolations(violations)]
  } finally {
    signal?.removeEventListener('abort', cancel)
    cancel()
  }
}

export async function getViolationsPage(params = {}, signal) {
  if (isMockMode) {
    await new Promise((resolve) => setTimeout(resolve, 450))
    return mockViolations.filter((item) => {
      if (params.sessionId && item.sessionId !== params.sessionId) return false
      if (params.vehicleType && item.vehicleType !== params.vehicleType) return false
      if (params.violationType && item.violationType !== params.violationType) return false
      return true
    }).map((item) => ({ ...item }))
  }
  const { data } = await axiosClient.get('/violations', { params, signal })
  return data
}

export async function deleteSession(sessionId) {
  if (isMockMode) {
    await new Promise((resolve) => setTimeout(resolve, 700))
    return { success: true, mock: true }
  }
  const { data } = await axiosClient.delete(`/sessions/${sessionId}`)
  return data
}
