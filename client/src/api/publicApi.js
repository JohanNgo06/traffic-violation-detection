import axios from 'axios'
import { API_BASE_URL } from './apiConfig.js'

export const publicApiClient = axios.create({
  baseURL: API_BASE_URL,
})

export async function lookupByPlate(plate) {
  const { data } = await publicApiClient.get('/public/lookup', {
    params: { plate },
  })
  return data
}
