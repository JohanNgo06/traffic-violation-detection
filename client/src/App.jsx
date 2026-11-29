
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import PrivateRoute from './components/PrivateRoute.jsx'
import MainLayout from './layouts/MainLayout.jsx'
import LoginPage from './pages/LoginPage.jsx'
import RegisterPage from './pages/RegisterPage.jsx'
import UploadPage from './pages/UploadPage.jsx'
import {
  DashboardPage,
  SessionsPage,
  ViolationsPage,
} from './pages/WorkspacePages.jsx'

function MonitorPage() {
  const { sessionId } = useParams()
  const location = useLocation()
  const streamUrl = location.state?.streamUrl

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-white/[0.07] bg-[#0c1523] p-5">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-300">Phiên đang phân tích</p>
        <h2 className="mt-2 text-xl font-semibold text-white">Giám sát video #{sessionId}</h2>
      </section>
      {streamUrl ? (
        <section className="overflow-hidden rounded-2xl border border-white/[0.07] bg-black">
          <img
            alt="Luồng phân tích video"
            className="mx-auto max-h-[70vh] w-full object-contain"
            src={streamUrl}
          />
        </section>
      ) : (
        <section className="rounded-2xl border border-dashed border-slate-700/70 bg-white/[0.015] p-6 text-sm text-slate-400">
          Không có địa chỉ luồng trong điều hướng. Quay lại trang tải video để khởi động phân tích.
        </section>
      )}
    </div>
  )
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route element={<PrivateRoute />}>
          <Route element={<MainLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/upload" element={<UploadPage />} />
            <Route path="/violations" element={<ViolationsPage />} />
            <Route path="/sessions" element={<SessionsPage />} />
            <Route path="/monitor/:sessionId" element={<MonitorPage />} />
          </Route>
        </Route>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </BrowserRouter>
  )
}

export default App
