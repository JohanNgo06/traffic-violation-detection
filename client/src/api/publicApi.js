import axios from 'axios'
import { API_BASE_URL, requireApi } from './apiConfig.js'

export const publicApiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: { Authorization: false },
  withCredentials: false,
  withXSRFToken: false,
  timeout: 15000,
})

publicApiClient.interceptors.request.use(config => {
  requireApi(config)
  config.headers.delete('Authorization')
  config.withCredentials = false
  config.withXSRFToken = false
  return config
})

export async function lookupByPlate(plate, signal) {
  const { data } = await publicApiClient.get('/public/lookup', {
    params: { plate },
    signal,
  })
  return data
}
