import { useEffect, useRef, useState } from 'react'
import { LoaderCircle, LockKeyhole, Mail, UserRound } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import axiosClient from '../api/axiosClient.js'
import AuthPageShell from '../components/AuthPageShell.jsx'

function RegisterPage() {
  const navigate = useNavigate()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  const pending = useRef(null)
  useEffect(() => () => pending.current?.abort(), [])

  async function handleSubmit(event) {
    event.preventDefault()
    if (pending.current) return
    setErrorMessage('')

    const normalizedName = fullName.trim()
    const normalizedEmail = email.trim()
    if (!normalizedName) {
      setErrorMessage('Vui lòng nhập họ và tên.')
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setErrorMessage('Vui lòng nhập địa chỉ email hợp lệ.')
      return
    }
    if (password.length < 8) {
      setErrorMessage('Mật khẩu cần có ít nhất 8 ký tự.')
      return
    }
    if (password !== confirmPassword) {
      setErrorMessage('Mật khẩu xác nhận không khớp.')
      return
    }

    const controller = new AbortController()
    pending.current = controller
    setIsLoading(true)
    try {
      await axiosClient.post('/auth/register', {
        fullName: normalizedName,
        email: normalizedEmail,
        password,
      }, { signal: controller.signal })
      if (controller.signal.aborted) return

      navigate('/login', {
        replace: true,
        state: { registered: true },
      })
    } catch (error) {
      if (controller.signal.aborted) return
      setErrorMessage(error.message || 'Đăng ký thất bại. Vui lòng thử lại.')
    } finally {
      pending.current = null
      if (!controller.signal.aborted) setIsLoading(false)
    }
  }

  return (
    <AuthPageShell
      mode="register"
      title="Tạo tài khoản"
      subtitle="Đăng ký để quản lý video và theo dõi các vi phạm giao thông."
    >
      {errorMessage && (
        <div className="mb-5 rounded-xl border border-red-300/30 bg-red-300/[0.08] px-4 py-3 text-sm leading-5 text-red-100" role="alert">
          {errorMessage}
        </div>
      )}

      <form className="space-y-4" onSubmit={handleSubmit}>
        <InputField
          autoComplete="name"
          icon={<UserRound size={17} />}
          id="fullName"
          label="Họ và tên"
          onChange={setFullName}
          placeholder="Nguyễn Văn A"
          value={fullName}
        />
        <InputField
          autoComplete="email"
          icon={<Mail size={17} />}
          id="email"
          label="Email"
          onChange={setEmail}
          placeholder="ten@congty.vn"
          type="email"
          value={email}
        />
        <InputField
          autoComplete="new-password"
          icon={<LockKeyhole size={17} />}
          id="password"
          label="Mật khẩu"
          onChange={setPassword}
          placeholder="Tối thiểu 8 ký tự"
          type="password"
          value={password}
        />
        <InputField
          autoComplete="new-password"
          icon={<LockKeyhole size={17} />}
          id="confirmPassword"
          label="Xác nhận mật khẩu"
          onChange={setConfirmPassword}
          placeholder="Nhập lại mật khẩu"
          type="password"
          value={confirmPassword}
        />
        <button
          className="tv-button tv-button-primary mt-2 w-full"
          disabled={isLoading}
          type="submit"
        >
          {isLoading ? <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" size={17} /> : null}
          {isLoading ? 'Đang tạo tài khoản...' : 'Tạo tài khoản'}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-traffic-secondary">
        Đã có tài khoản?{' '}
        <Link className="rounded-sm font-semibold text-traffic-accent transition-colors hover:text-[#8bd0c2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-traffic-accent" to="/login">
          Đăng nhập
        </Link>
      </p>
    </AuthPageShell>
  )
}

function InputField({ autoComplete, icon, id, label, onChange, placeholder, type = 'text', value }) {
  return (
    <div>
      <label className="mb-2 block text-[13px] font-semibold text-traffic-primary" htmlFor={id}>{label}</label>
      <div className="relative">
        <span aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-traffic-secondary">{icon}</span>
        <input
          autoComplete={autoComplete}
          className="tv-control w-full pl-11 pr-4 text-sm transition-colors placeholder:text-traffic-secondary focus:border-traffic-accent"
          id={id}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          required
          type={type}
          value={value}
        />
      </div>
    </div>
  )
}

export default RegisterPage
