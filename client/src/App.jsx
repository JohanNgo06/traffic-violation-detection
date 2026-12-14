
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import PageBoundary from './components/PageBoundary.jsx'
import PrivateRoute from './components/PrivateRoute.jsx'
import { useEffect, useState } from 'react'

// Hiển thị ngay khi tải xong module. Chuyển lại trang đã tải không cần qua trạng thái chờ.
function routePage(load) {
  let cached
  return function RoutePage() {
    const [Page, setPage] = useState(() => cached)
    useEffect(() => {
      if (Page) return
      let active = true
      load().then(module => {
        cached = module.default
        if (active) setPage(() => module.default)
      }).catch(() => {
        if (active) setPage(() => RouteLoadError)
      })
      return () => { active = false }
    }, [Page])
    return Page
      ? <Page />
      : <p className="tv-management-page p-5 text-traffic-secondary" role="status">Đang tải trang…</p>
  }
}

function RouteLoadError() {
  return (
    <section className="tv-management-page p-5" role="alert">
      <div className="tv-state-error-panel">
        <p>Không tải được trang. Hãy kiểm tra kết nối hoặc tải lại để mở phiên bản mới.</p>
        <button type="button" className="tv-button tv-button-secondary" onClick={() => window.location.reload()}>
          Tải lại trang
        </button>
      </div>
    </section>
  )
}

const MainLayout = routePage(() => import('./layouts/MainLayout.jsx'))
const LoginPage = routePage(() => import('./pages/LoginPage.jsx'))
const RegisterPage = routePage(() => import('./pages/RegisterPage.jsx'))
const UploadPage = routePage(() => import('./pages/UploadPage.jsx'))
const MonitorPage = routePage(() => import('./pages/MonitorPage.jsx'))
const DashboardPage = routePage(() => import('./pages/DashboardPage.jsx'))
const SessionsPage = routePage(() => import('./pages/SessionsPage.jsx'))
const ViolationsPage = routePage(() => import('./pages/ViolationsPage.jsx'))
const PublicLookupPage = routePage(() => import('./pages/PublicLookupPage.jsx'))
const VehiclesPage = routePage(() => import('./pages/VehiclesPage.jsx'))
const FineRulesPage = routePage(() => import('./pages/FineRulesPage.jsx'))

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<PageBoundary />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/tra-cuu" element={<PublicLookupPage />} />
        </Route>
        <Route element={<PrivateRoute />}>
          <Route element={<MainLayout />}>
            <Route element={<PageBoundary />}>
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/upload" element={<UploadPage />} />
              <Route path="/violations" element={<ViolationsPage />} />
              <Route path="/sessions" element={<SessionsPage />} />
              <Route path="/monitor/:sessionId" element={<MonitorPage />} />
              <Route path="/vehicles" element={<VehiclesPage />} />
              <Route path="/fine-rules" element={<FineRulesPage />} />
            </Route>
          </Route>
        </Route>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </BrowserRouter>
  )
}

export default App
