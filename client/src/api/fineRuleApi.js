import axiosClient from './axiosClient.js'

export async function getFineRules(params = {}, signal) {
  const { data } = await axiosClient.get('/fine-rules', { params, signal })
  return data
}

export async function updateFineRule(id, data) {
  const { data: response } = await axiosClient.put(
    `/fine-rules/${encodeURIComponent(id)}`,
    data,
  )
  return response
}
