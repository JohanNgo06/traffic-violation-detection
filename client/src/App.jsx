
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import PrivateRoute from './components/PrivateRoute.jsx'
import MainLayout from './layouts/MainLayout.jsx'
import LoginPage from './pages/LoginPage.jsx'
import RegisterPage from './pages/RegisterPage.jsx'
import UploadPage from './pages/UploadPage.jsx'
import MonitorPage from './pages/MonitorPage.jsx'
import DashboardPage from './pages/DashboardPage.jsx'
import SessionsPage from './pages/SessionsPage.jsx'
import ViolationsPage from './pages/ViolationsPage.jsx'
import PublicLookupPage from './pages/PublicLookupPage.jsx'
import VehiclesPage from './pages/VehiclesPage.jsx'
import FineRulesPage from './pages/FineRulesPage.jsx'


function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/tra-cuu" element={<PublicLookupPage />} />
        <Route element={<PrivateRoute />}>
          <Route element={<MainLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/upload" element={<UploadPage />} />
            <Route path="/violations" element={<ViolationsPage />} />
            <Route path="/sessions" element={<SessionsPage />} />
            <Route path="/monitor/:sessionId" element={<MonitorPage />} />
            <Route path="/vehicles" element={<VehiclesPage />} />
            <Route path="/fine-rules" element={<FineRulesPage />} />
          </Route>
        </Route>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </BrowserRouter>
  )
}

export default App
