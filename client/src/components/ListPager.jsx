// Chỉ phân trang phần hiển thị. Bộ lọc, thống kê và Excel vẫn dùng toàn bộ dữ liệu.
export default function ListPager({ total, page, size, onChange }) {
  const pages = Math.ceil(total / size)
  if (pages <= 1) return null
  return (
    <nav aria-label="Phân trang danh sách" className="flex flex-wrap items-center justify-end gap-3 text-sm text-traffic-secondary">
      <button className="tv-evidence-button" type="button" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        Trước
      </button>
      <span role="status">Trang {page} / {pages}</span>
      <button className="tv-evidence-button" type="button" disabled={page >= pages} onClick={() => onChange(page + 1)}>
        Sau
      </button>
    </nav>
  )
}
