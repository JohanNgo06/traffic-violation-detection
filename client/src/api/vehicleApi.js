import axiosClient from './axiosClient.js'

export async function getVehicles(params = {}, signal) {
  const { data } = await axiosClient.get('/vehicles', { params, signal })
  return data
}

export async function getVehicleByPlate(plate, params = {}, signal) {
  const { data } = await axiosClient.get(
    `/vehicles/${encodeURIComponent(plate)}`,
    { params, signal },
  )
  return data
}
