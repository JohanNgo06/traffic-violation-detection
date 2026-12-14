import { Navigate, Outlet } from 'react-router-dom'
import { getToken } from '../utils/authStorage.js'

function PrivateRoute() {
  return getToken() ? <Outlet /> : <Navigate to="/login" replace />
}

export default PrivateRoute
