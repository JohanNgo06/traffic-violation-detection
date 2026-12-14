import { useEffect, useRef, useState } from 'react'
import { LoaderCircle, LockKeyhole, Mail, Search } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import axiosClient from '../api/axiosClient.js'
import AuthPageShell from '../components/AuthPageShell.jsx'
import { saveAuth } from '../utils/authStorage.js'

function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const successMessage = location.state?.registered === true && 'Đăng ký thành công. Vui lòng đăng nhập.'

  const pending = useRef(null)
  useEffect(() => () => pending.current?.abort(), [])

  async function handleSubmit(event) {
    event.preventDefault()
    if (pending.current) return
    setErrorMessage('')

    const normalizedEmail = email.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setErrorMessage('Vui lòng nhập địa chỉ email hợp lệ.')
      return
    }

    if (!password) {
      setErrorMessage('Vui lòng nhập mật khẩu.')
      return
    }

    const controller = new AbortController()
    pending.current = controller
    setIsLoading(true)
    try {
      const { data } = await axiosClient.post('/auth/login', {
        email: normalizedEmail,
        password,
      }, { signal: controller.signal })
      if (controller.signal.aborted) return

      saveAuth(data?.token, data?.user)
      navigate('/dashboard', { replace: true })
    } catch (error) {
      if (controller.signal.aborted) return
      setErrorMessage(error.message || 'Đăng nhập thất bại. Vui lòng thử lại.')
    } finally {
      pending.current = null
      if (!controller.signal.aborted) setIsLoading(false)
    }
  }

  return (
    <AuthPageShell
      mode="login"
      title="Đăng nhập"
      subtitle="Nhập thông tin tài khoản để truy cập không gian quản trị."
    >
      {successMessage && (
        <div className="mb-5 rounded-xl border border-traffic-accent/30 bg-traffic-accent/[0.08] px-4 py-3 text-sm leading-5 text-[#c8eee5]" role="status">
          {successMessage}
        </div>
      )}
      {errorMessage && <FormAlert message={errorMessage} />}

      <form className="space-y-5" onSubmit={handleSubmit}>
        <div>
          <label className="mb-2 block text-[13px] font-semibold text-traffic-primary" htmlFor="email">Email</label>
          <div className="relative">
            <Mail aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-traffic-secondary" size={17} />
            <input
              autoComplete="email"
              className="tv-control w-full pl-11 pr-4 text-sm transition-colors placeholder:text-traffic-secondary focus:border-traffic-accent"
              id="email"
              onChange={(event) => setEmail(event.target.value)}
              placeholder="ten@congty.vn"
              required
              type="email"
              value={email}
            />
          </div>
        </div>
        <div>
          <label className="mb-2 block text-[13px] font-semibold text-traffic-primary" htmlFor="password">Mật khẩu</label>
          <div className="relative">
            <LockKeyhole aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-traffic-secondary" size={17} />
            <input
              autoComplete="current-password"
              className="tv-control w-full pl-11 pr-4 text-sm transition-colors placeholder:text-traffic-secondary focus:border-traffic-accent"
              id="password"
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Nhập mật khẩu"
              required
              type="password"
              value={password}
            />
          </div>
        </div>
        <button
          className="tv-button tv-button-primary w-full"
          disabled={isLoading}
          type="submit"
        >
          {isLoading ? <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" size={17} /> : null}
          {isLoading ? 'Đang đăng nhập...' : 'Đăng nhập'}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-traffic-secondary">
        Chưa có tài khoản?{' '}
        <Link className="rounded-sm font-semibold text-traffic-accent transition-colors hover:text-[#8bd0c2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-traffic-accent" to="/register">
          Tạo tài khoản
        </Link>
      </p>
      <Link
        to="/tra-cuu"
        className="tv-button tv-button-secondary mt-5 w-full text-traffic-accent"
      >
        <Search size={16} aria-hidden="true" /> Tra cứu phạt nguội
      </Link>
    </AuthPageShell>
  )
}

function FormAlert({ message }) {
  return (
    <div className="mb-5 rounded-xl border border-red-300/30 bg-red-300/[0.08] px-4 py-3 text-sm leading-5 text-red-100" role="alert">
      {message}
    </div>
  )
}

export default LoginPage
