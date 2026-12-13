import { Search } from 'lucide-react'
import { Link } from 'react-router-dom'

function PublicLookupPage() {
  return (
    <main className="min-h-screen bg-traffic-bg px-5 py-6 text-traffic-primary sm:px-8 sm:py-8">
      <div className="mx-auto max-w-[1200px]">
        <header className="flex items-center justify-between border-b border-traffic-border pb-5">
          <Link className="text-sm font-bold tracking-wide text-traffic-primary" to="/login">
            Traffic Vision
          </Link>
          <Link
            className="rounded-lg border border-traffic-border px-3 py-2 text-sm text-traffic-secondary transition-colors hover:border-traffic-accent/40 hover:text-traffic-primary"
            to="/login"
          >
            Đăng nhập
          </Link>
        </header>

        <section className="mt-16 max-w-2xl rounded-2xl border border-traffic-border bg-traffic-surface p-6 shadow-[0_20px_50px_rgba(0,0,0,0.2)] sm:mt-24 sm:p-9">
          <span className="mb-5 flex h-11 w-11 items-center justify-center rounded-xl border border-traffic-accent/25 bg-traffic-accent/[0.08] text-traffic-accent">
            <Search aria-hidden="true" size={20} />
          </span>
          <p className="mb-2 text-xs font-semibold text-traffic-accent">Tra cứu phương tiện</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Tra cứu công khai</h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-traffic-secondary">
            Trang nền tảng cho tra cứu thông tin vi phạm theo biển số.
          </p>
          <div className="mt-7 border-t border-traffic-border pt-5 text-sm leading-6 text-traffic-secondary">
            Backend hiện chưa cung cấp endpoint <code className="text-traffic-primary">/api/public/lookup</code>;
            chức năng tra cứu chưa khả dụng.
          </div>
        </section>
      </div>
    </main>
  )
}

export default PublicLookupPage
