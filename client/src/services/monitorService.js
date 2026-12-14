import { io } from 'socket.io-client'
import axiosClient from '../api/axiosClient.js'
import { matchesSession } from './sessionProcessing.js'
import { isMockMode, services } from '../api/apiConfig.js'

export { isMockMode as isMonitorMockMode }

export function stopConfirmed(data, sessionId) {
  if (!matchesSession(data, sessionId) || !matchesSession(data?.workerResponse, sessionId)) return false
  return data?.success === true || data?.workerResponse?.sessionId === sessionId ||
    ['pending', 'stopped', 'completed'].includes(data?.session?.status)
}

export async function stopMonitorSession(sessionId, signal) {
  if (isMockMode) {
    await new Promise((resolve) => setTimeout(resolve, 700))
    return { success: true, mock: true }
  }

  if (typeof sessionId !== 'string' || !/^[\w-]+$/.test(sessionId)) {
    throw new Error('Mã phiên không hợp lệ.')
  }
  const { data } = await axiosClient.post(`/sessions/${sessionId}/stop`, undefined, {
    signal, timeout: 20000,
  })
  return data
}

export function connectMonitorSocket({ userId, sessionId, onViolation, onStatus }) {
  if (isMockMode || !services.socket) return null

  const socket = io(services.socket, {
    transports: ['websocket'],
  })

  socket.on('connect', () => {
    socket.emit('join_room', userId)
    onStatus?.('connected')
  })

  socket.on('disconnect', () => onStatus?.('disconnected'))
  socket.on('connect_error', () => onStatus?.('disconnected'))
  socket.on('reconnect', () => onStatus?.('connected'))
  socket.on('new_violation', (payload) => {
    if (payload?.sessionId === sessionId) {
      onViolation?.(payload)
    }
  })

  return socket
}
