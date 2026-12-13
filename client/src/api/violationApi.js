import axiosClient from './axiosClient.js'

export async function updateViolation(id, data) {
  const { data: response } = await axiosClient.patch(
    `/violations/${encodeURIComponent(id)}`,
    data,
  )
  return response
}

export async function getViolationBundles(params = {}) {
  const { data } = await axiosClient.get('/violations/bundles', { params })
  return data
}

export async function getViolationReport(id) {
  const { data } = await axiosClient.get(
    `/violations/${encodeURIComponent(id)}/report`,
  )
  return data
}
