import { TrafficCone } from 'lucide-react'
import { Link } from 'react-router-dom'
import ThemeMenu from '../theme/ThemeMenu.jsx'

const photoSource =
  'https://commons.wikimedia.org/wiki/File:1025052_An_aerial_view_of_the_traffic_circle_in_Kabul_2013.jpg'

function AuthPageShell({ children, mode, subtitle, title }) {
  return (
    <main className="min-h-screen bg-traffic-bg text-traffic-primary">
      <div className="mx-auto grid min-h-screen max-w-[1680px] lg:grid-cols-[minmax(0,1.08fr)_minmax(430px,0.92fr)]">
        <section
          aria-label="Giới thiệu Traffic Vision"
          className="relative hidden min-h-screen overflow-hidden bg-[#091319] lg:block"
        >
          <figure className="auth-hero__figure">
            <img
              alt="Giao lộ vòng xuyến đông xe nhìn từ trên cao, nhiều phương tiện lưu thông"
              className="h-full w-full object-cover"
              fetchPriority="high"
              src="/images/traffic-vision-auth-intersection.jpg"
            />
            <div aria-hidden="true" className="auth-hero__shade" />
            <div aria-hidden="true" className="auth-hero__gradient" />
            <figcaption className="auth-hero__caption">
              <p className="max-w-sm">
                Ảnh tư liệu minh họa, không phải dữ liệu giám sát trực tiếp.
              </p>
              <p className="text-left sm:text-right">
                <a
                  className="auth-hero__source"
                  href={photoSource}
                  rel="noreferrer"
                  target="_blank"
                >
                  Ảnh: Staff Sgt. Rachel M. Copeland, U.S. Army (Public domain)
                </a>
              </p>
            </figcaption>
          </figure>

          <div className="auth-hero__stack">
            <header className="auth-hero__header">
              <BrandMark />
            </header>

            <div className="auth-hero__copy">
              <p className="auth-hero__eyebrow">
                {mode === 'login' ? 'Phân tích video giao thông bằng AI' : 'Không gian làm việc Traffic Vision'}
              </p>
              <h1 className="auth-hero__headline">
                Nhìn ra vi phạm.
                <br />
                Giữ lại bằng chứng.
              </h1>
              <p className="auth-hero__description">
                Traffic Vision hỗ trợ phân tích video giao thông, nhận diện phương tiện và tra cứu sự kiện trong cùng một quy trình.
              </p>
            </div>
          </div>
        </section>

        <section className="tv-auth-panel relative flex min-h-screen flex-col px-5 py-5 sm:px-8 lg:justify-center lg:px-8 xl:px-14">
          <div className="tv-auth-theme">
            <ThemeMenu />
          </div>
          <div className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center py-12 sm:py-4">
            <div className="mb-7 lg:hidden">
              <BrandMark />
            </div>

            <div className="rounded-2xl border border-traffic-border bg-traffic-surface px-5 py-6 sm:px-8 sm:py-8">
              <div className="mb-7">
                <p className="mb-2 text-sm font-semibold text-traffic-accent">
                  {mode === 'login' ? 'Truy cập không gian điều hành' : 'Tạo tài khoản Traffic Vision'}
                </p>
                <h2 className="text-[1.75rem] font-semibold tracking-tight text-traffic-primary">{title}</h2>
                <p className="mt-2 text-sm leading-6 text-traffic-secondary">{subtitle}</p>
              </div>
              {children}
            </div>
          </div>
        </section>
      </div>
    </main>
  )
}

function BrandMark() {
  return (
    <Link
      aria-label="Traffic Vision, về trang chủ"
      className="auth-hero__brand-link"
      to="/"
    >
      <span className="auth-hero__brand-icon">
        <TrafficCone aria-hidden="true" size={23} strokeWidth={1.8} />
      </span>
      <span className="auth-hero__brand-copy">
        <span className="auth-hero__brand-name">Traffic Vision</span>
        <span className="auth-hero__brand-tagline">Điều hành giao thông AI</span>
      </span>
    </Link>
  )
}

export default AuthPageShell
