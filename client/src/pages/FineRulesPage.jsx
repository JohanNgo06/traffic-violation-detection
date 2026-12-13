import { SlidersHorizontal } from 'lucide-react'

function FineRulesPage() {
  return (
    <div className="tv-management-page">
      <header className="tv-management-heading">
        <div>
          <p className="tv-management-kicker">Quản lý quy định</p>
          <h2 className="tv-management-title">Cấu hình bảng giá phạt</h2>
          <p className="tv-management-description">
            Trang nền tảng cho việc xem và quản lý mức phạt theo loại vi phạm.
          </p>
        </div>
      </header>

      <section
        aria-label="Trạng thái tích hợp API mức phạt"
        className="flex max-w-3xl items-start gap-4 rounded-2xl border border-traffic-border bg-traffic-surface p-5 sm:p-6"
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-traffic-accent/25 bg-traffic-accent/[0.08] text-traffic-accent">
          <SlidersHorizontal aria-hidden="true" size={20} />
        </span>
        <div>
          <h3 className="text-sm font-semibold text-traffic-primary">API chưa được Backend cung cấp</h3>
          <p className="mt-1.5 text-sm leading-6 text-traffic-secondary">
            Chưa có endpoint <code className="text-traffic-primary">/api/fine-rules</code>;
            chưa thể xem hoặc cập nhật mức phạt.
          </p>
        </div>
      </section>
    </div>
  )
}

export default FineRulesPage
