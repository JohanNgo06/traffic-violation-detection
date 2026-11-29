import { io } from 'socket.io-client'
import axiosClient from '../api/axiosClient.js'

export const isMonitorMockMode =
  String(import.meta.env.VITE_USE_MOCK_API).toLowerCase() !== 'false'

export async function stopMonitorSession(sessionId) {
  if (isMonitorMockMode) {
    await new Promise((resolve) => setTimeout(resolve, 700))
    return { success: true, mock: true }
  }

  const { data } = await axiosClient.post(`/sessions/${sessionId}/stop`)
  return data
}

export function connectMonitorSocket({ userId, sessionId, onViolation, onStatus }) {
  if (isMonitorMockMode) return null

  const socket = io('http://localhost:5000', {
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
