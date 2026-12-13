import { useEffect, useState } from 'react'
import ViolationDialog from './ViolationDialog.jsx'

// Giữ nguyên modal hậu kiểm bên dưới khi tải, hủy hoặc thử lại module in.
export default function ReportLauncher(props) {
  const [Report, setReport] = useState(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    import('./ViolationReportModal.jsx').then(module => {
      if (active) setReport(() => module.default)
    }).catch(() => {
      if (active) setFailed(true)
    })
    return () => { active = false }
  }, [attempt])

  if (Report) return <Report {...props} />
  return (
    <ViolationDialog titleId="load-report" className="tv-review-confirm" onDismiss={props.onClose}>
      <h3 id="load-report">Báo cáo vi phạm</h3>
      {failed
        ? <p role="alert">Không tải được công cụ in. Hãy kiểm tra kết nối hoặc tải lại trang sau khi lưu chỉnh sửa.</p>
        : <p role="status">Đang tải công cụ in…</p>}
      <div className="tv-review-actions">
        <button type="button" className="tv-button tv-button-secondary" onClick={props.onClose}>Đóng</button>
        {failed && <button type="button" className="tv-button tv-button-primary" onClick={() => {
          setFailed(false)
          setAttempt(value => value + 1)
        }}>Thử lại</button>}
      </div>
    </ViolationDialog>
  )
}
