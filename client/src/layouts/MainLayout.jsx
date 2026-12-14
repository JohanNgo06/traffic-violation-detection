import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  CarFront,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  LayoutDashboard,
  LogOut,
  Menu,
  SlidersHorizontal,
  TrafficCone,
  Upload,
  X,
} from 'lucide-react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { clearAuth, getStoredUser } from '../utils/authStorage.js'
import ThemeMenu from '../theme/ThemeMenu.jsx'

const navigation = [
  { label: 'Tổng quan', path: '/dashboard', icon: LayoutDashboard },
  { label: 'Tải video & Kẻ vạch', path: '/upload', icon: Upload },
  { label: 'Lịch sử vi phạm', path: '/violations', icon: AlertTriangle },
  { label: 'Video của tôi', path: '/sessions', icon: Clapperboard },
  { label: 'Phương tiện tái phạm', path: '/vehicles', icon: CarFront },
  { label: 'Cấu hình bảng giá phạt', path: '/fine-rules', icon: SlidersHorizontal },
]

function MainLayout() {
  const [isCollapsed, setIsCollapsed] = useState(false)
  const [isMobileOpen, setIsMobileOpen] = useState(false)
  const [desktop, setDesktop] = useState(() => window.matchMedia('(min-width: 64rem)').matches)
  const openButton = useRef(null)
  const closeButton = useRef(null)
  const restoreFocus = useRef(false)

  useEffect(() => {
    const media = window.matchMedia('(min-width: 64rem)')
    function update() {
      setDesktop(media.matches)
      if (media.matches) setIsMobileOpen(false)
    }
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  useLayoutEffect(() => {
    if (isMobileOpen) {
      restoreFocus.current = true
      closeButton.current?.focus()
    } else if (restoreFocus.current) {
      restoreFocus.current = false
      if (!desktop) openButton.current?.focus()
    }
  }, [desktop, isMobileOpen])

  function handleMenuKey(event) {
    if (!isMobileOpen) return
    if (event.key === 'Escape') {
      event.preventDefault()
      setIsMobileOpen(false)
    } else if (event.key === 'Tab') {
      const first = closeButton.current
      const last = event.currentTarget.querySelector('nav a:last-child')
      if (event.shiftKey ? event.target === first : event.target === last) {
        event.preventDefault()
        const target = event.shiftKey ? last : first
        target?.focus()
      }
    }
  }

  const navigate = useNavigate()
  const location = useLocation()
  const user = getStoredUser()
  const currentPage = navigation.find(({ path }) => path === location.pathname)
  const isMonitorPage = location.pathname.startsWith('/monitor/')
  const sessionId = isMonitorPage ? location.pathname.slice('/monitor/'.length).split('/')[0] : ''
  const pageTitle = currentPage?.label || (isMonitorPage ? 'Giám sát trực tiếp' : 'Traffic Vision')

  function handleLogout() {
    clearAuth()
    navigate('/login', { replace: true })
  }

  return (
    <div className="tv-app-shell min-h-screen bg-traffic-bg text-traffic-primary">
      {isMobileOpen && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-30 bg-[#02080b]/75 lg:hidden"
          onClick={() => setIsMobileOpen(false)}
        />
      )}

      <aside
        id="main-sidebar"
        aria-label="Menu điều hướng"
        inert={!desktop && !isMobileOpen}
        onKeyDown={handleMenuKey}
        className={`tv-app-sidebar fixed inset-y-0 left-0 z-40 flex w-[272px] flex-col border-r border-traffic-border bg-traffic-surface shadow-[12px_0_32px_rgba(0,0,0,0.18)] transition-[transform,width] duration-200 motion-reduce:transition-none lg:shadow-none ${
          isMobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        } ${isCollapsed ? 'lg:w-[68px]' : 'lg:w-[232px]'}`}
      >
        <div
          className={`flex h-[68px] shrink-0 items-center border-b border-traffic-border ${
            isCollapsed && !isMobileOpen ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="tv-brand-mark flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-traffic-accent/35 bg-traffic-accent/10 text-traffic-accent">
              <TrafficCone aria-hidden="true" size={21} strokeWidth={1.8} />
            </span>
            {(!isCollapsed || isMobileOpen) && (
              <div className="min-w-0">
                <p className="truncate text-sm font-bold tracking-[0.015em] text-traffic-primary">Traffic Vision</p>
                <p className="mt-0.5 truncate text-[11px] font-medium text-traffic-secondary">Điều hành giao thông AI</p>
              </div>
            )}
          </div>
          <button
            ref={closeButton}
            aria-label="Đóng menu"
            className="tv-interactive rounded-lg p-2 text-traffic-secondary transition-colors hover:bg-white/[0.05] hover:text-traffic-primary lg:hidden"
            onClick={() => setIsMobileOpen(false)}
            type="button"
          >
            <X aria-hidden="true" size={18} />
          </button>
        </div>

        {(!isCollapsed || isMobileOpen) && (
          <div className="px-4 pb-2 pt-6 text-[11px] font-semibold text-traffic-secondary">
            Không gian làm việc
          </div>
        )}

        <nav aria-label="Điều hướng chính" className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2.5 py-1 lg:py-0">
          {navigation.map(({ icon: Icon, label, path }) => (
            <NavLink
              aria-label={isCollapsed && !isMobileOpen ? label : undefined}
              className={({ isActive }) => `tv-nav-link group relative flex min-h-11 items-center gap-3 rounded-[9px] border px-3 py-2.5 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-traffic-accent motion-reduce:transition-none ${
                isActive
                  ? 'border-traffic-accent/30 bg-traffic-accent/10 text-traffic-primary'
                  : 'border-transparent text-traffic-secondary hover:bg-white/[0.045] hover:text-traffic-primary'
              } ${isCollapsed && !isMobileOpen ? 'justify-center px-2' : ''}`}
              key={path}
              onClick={() => setIsMobileOpen(false)}
              title={isCollapsed && !isMobileOpen ? label : undefined}
              to={path}
            >
              <Icon
                aria-hidden="true"
                className={`shrink-0 transition-colors ${
                  location.pathname === path ? 'text-traffic-accent' : 'text-current'
                }`}
                size={18}
                strokeWidth={1.8}
              />
              {(!isCollapsed || isMobileOpen) && <span className="min-w-0 truncate">{label}</span>}
              {(!isCollapsed || isMobileOpen) && location.pathname === path && (
                <span aria-hidden="true" className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-traffic-accent" />
              )}
            </NavLink>
          ))}
        </nav>

        <button
          aria-label={isCollapsed ? 'Mở rộng sidebar' : 'Thu gọn sidebar'}
          className="tv-interactive hidden h-12 shrink-0 items-center justify-center gap-2 border-t border-traffic-border text-xs font-medium text-traffic-secondary transition-colors hover:bg-white/[0.04] hover:text-traffic-primary focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-traffic-accent lg:flex"
          onClick={() => setIsCollapsed((collapsed) => !collapsed)}
          type="button"
        >
          {isCollapsed ? (
            <ChevronRight aria-hidden="true" size={17} />
          ) : (
            <>
              Thu gọn
              <ChevronLeft aria-hidden="true" size={16} />
            </>
          )}
        </button>
      </aside>

      <div
        inert={isMobileOpen}
        className={`min-h-screen transition-[padding] duration-200 motion-reduce:transition-none ${
          isCollapsed ? 'lg:pl-[68px]' : 'lg:pl-[232px]'
        }`}
      >
        <header className="tv-app-header sticky top-0 z-20 flex h-[68px] items-center justify-between border-b border-traffic-border bg-traffic-bg px-4 sm:px-6 xl:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              ref={openButton}
              aria-controls="main-sidebar"
              aria-expanded={isMobileOpen}
              aria-label="Mở menu"
              className="tv-interactive -ml-2 rounded-lg p-2 text-traffic-secondary transition-colors hover:bg-white/[0.05] hover:text-traffic-primary lg:hidden"
              onClick={() => setIsMobileOpen(true)}
              type="button"
            >
              <Menu aria-hidden="true" size={20} />
            </button>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-traffic-secondary">
                {isMonitorPage ? 'Giám sát phiên' : 'Trung tâm điều hành'}
              </p>
              <div className="flex min-w-0 items-baseline gap-2">
                <h1 className="truncate text-sm font-semibold text-traffic-primary sm:text-[15px]">{pageTitle}</h1>
                {isMonitorPage && sessionId && (
                  <span className="hidden truncate text-xs text-traffic-secondary sm:inline">
                    Phiên {sessionId}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-4">
            <div className="hidden min-w-0 text-right sm:block">
              <p className="max-w-48 truncate text-[13px] font-medium text-traffic-primary">
                {user?.fullName || 'Người dùng'}
              </p>
              <p className="mt-0.5 text-[11px] text-traffic-secondary">Tài khoản</p>
            </div>
            <div
              aria-label={`Người dùng ${user?.fullName || 'Người dùng'}`}
              className="tv-account-avatar flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-traffic-border text-sm font-semibold text-traffic-primary"
              role="img"
            >
              {(user?.fullName || 'U').trim().charAt(0).toUpperCase()}
            </div>
            <ThemeMenu />
            <button
              aria-label="Đăng xuất"
              className="tv-interactive inline-flex h-9 items-center justify-center gap-2 rounded-[9px] border border-traffic-border px-2.5 text-[13px] font-medium text-traffic-secondary transition-colors hover:border-traffic-accent/45 hover:bg-traffic-accent/10 hover:text-traffic-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-traffic-accent sm:px-3"
              onClick={handleLogout}
              title="Đăng xuất"
              type="button"
            >
              <LogOut aria-hidden="true" size={16} />
              <span className="hidden sm:inline">Đăng xuất</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1760px] px-4 py-5 sm:px-6 sm:py-6 xl:px-8 xl:py-7">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

export default MainLayout
