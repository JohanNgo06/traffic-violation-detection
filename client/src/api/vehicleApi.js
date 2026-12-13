import axiosClient from './axiosClient.js'

export async function getVehicles(params = {}) {
  const { data } = await axiosClient.get('/vehicles', { params })
  return data
}

export async function getVehicleByPlate(plate) {
  const { data } = await axiosClient.get(
    `/vehicles/${encodeURIComponent(plate)}`,
  )
  return data
}
