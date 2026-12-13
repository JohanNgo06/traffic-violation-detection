import { services } from './apiConfig.js'
import axiosClient from './axiosClient.js'

export async function updateViolation(id, data) {
  const { data: response } = await axiosClient.patch(
    `/violations/${encodeURIComponent(id)}`,
    data,
  )
  return response
}

export async function getViolationBundles(params = {}, signal) {
  const { data } = await axiosClient.get('/violations/bundles', { params, signal })
  return data
}

export async function getViolationReport(id, signal) {
  const { data } = await axiosClient.get(
    `/violations/${encodeURIComponent(id)}/report`,
    { signal },
  )
  return data
}

export const getEvidenceUrl = services.mediaUrl
