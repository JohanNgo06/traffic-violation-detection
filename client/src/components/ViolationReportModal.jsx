import { useEffect, useRef, useState } from 'react'
import { checkImages, imageLabel, imageWaitMs } from '../utils/reportImages.js'
import { Printer, X } from 'lucide-react'
import { useReactToPrint } from 'react-to-print'
import { getEvidenceUrl, getViolationReport } from '../api/violationApi.js'
import { isMockMode, services } from '../api/apiConfig.js'
import { formatVnd, vehicleLabels, violationLabels } from '../utils/violation.js'
import { groupReport, lookupLink, requestMessage, reviewLabel, singleReport } from '../utils/violationReview.js'
import ViolationDialog from './ViolationDialog.jsx'
import paperStyles from './violationPaper.css?inline'

function EvidenceFigure({ path, label, failed }) {
  const url = getEvidenceUrl(path)
  return (
    <figure>
      {url && !failed
        ? <img decoding="async" referrerPolicy="no-referrer" src={url} alt={label} />
        : <p>{url ? 'Không tải được ảnh' : 'Chưa có ảnh'}</p>}
      <figcaption>{label}</figcaption>
    </figure>
  )
}

function ReportDocument({ report, failed }) {
  const link = lookupLink(report.plate, services.publicBase)
  const fields = [
    ['Tuyến đường / video', report.roadName || report.sessionTitle],
    ['Mã phiên giám sát', report.sessionId],
    ['Loại phương tiện', vehicleLabels[report.vehicleType] || report.vehicleType],
    ['Track ID', report.trackId],
    ['Biển số xe', report.plate || 'Chưa rõ biển'],
    ['Số lần vi phạm', report.violationCount],
  ]
  if (report.reviewStatus) fields.push(['Hậu kiểm', reviewLabel(report.reviewStatus)])

  return (
    <>
      <header>
        <strong>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</strong>
        <p>Độc lập - Tự do - Hạnh phúc</p>
        <h1>Biên bản vi phạm hành chính</h1>
        <p>{report.grouped ? 'Báo cáo tổng hợp dự thảo theo lượt xe' : 'Bản dự thảo'}</p>
        {report.grouped
          ? report.bundleId && <p>Mã nhóm {report.bundleId}</p>
          : <p>Mã biên bản {report.reportCode || 'chưa được cung cấp'}</p>}
      </header>
      <p className="tv-paper-note">Bản dự thảo phục vụ đồ án, không thay thế biên bản chính thức do cơ quan có thẩm quyền lập.</p>
      <dl>
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value === '' || value == null ? 'Chưa có dữ liệu' : value}</dd>
          </div>
        ))}
      </dl>
      <h2>Hành vi vi phạm và bằng chứng</h2>
      {report.violations.map((row, index) => (
        <section className="tv-paper-event" key={index}>
          <h3>{index + 1}. {violationLabels[row.violationType] || row.violationType}</h3>
          <dl>
            <div><dt>Thời điểm trong video</dt><dd>{row.timestampInVideo === null ? 'Chưa có dữ liệu' : `${row.timestampInVideo} giây`}</dd></div>
            <div><dt>Thời gian thực tế</dt><dd>{row.occurredAt || 'Chưa được xác nhận'}</dd></div>
            <div><dt>Căn cứ pháp lý</dt><dd>{row.legalBasis || 'Chưa có căn cứ pháp lý được xác nhận'}</dd></div>
            <div><dt>Tiền phạt</dt><dd>{formatVnd(row.fineAmount) ?? 'Chưa xác định mức phạt'}</dd></div>
            {row.reviewStatus && (report.grouped || row.reviewStatus !== report.reviewStatus) && (
              <div><dt>Hậu kiểm</dt><dd>{reviewLabel(row.reviewStatus)}</dd></div>
            )}
          </dl>
          <div className="tv-paper-images">
            <EvidenceFigure label="Ảnh toàn cảnh" path={row.fullImageUrl} failed={failed?.has(index * 2)} />
            <EvidenceFigure label="Ảnh phương tiện" path={row.cropImageUrl} failed={failed?.has(index * 2 + 1)} />
          </div>
        </section>
      ))}
      <footer>
        <dl>
          <div><dt>Tổng tiền phạt</dt><dd><strong>{formatVnd(report.totalFineAmount) ?? 'Chưa xác định tổng tiền phạt'}</strong></dd></div>
          <div><dt>Bằng chữ</dt><dd>{report.totalFineInWords || 'Chưa xác định'}</dd></div>
          <div>
            <dt>Tra cứu công khai</dt>
            <dd>{link?.startsWith('/') ? link : link ? <a href={link}>{link}</a> : 'Chưa có biển số để tra cứu'}</dd>
          </div>
        </dl>
        {link?.startsWith('/') && <p>Chưa cấu hình địa chỉ công khai. Đường dẫn trên là đường dẫn tương đối.</p>}
      </footer>
    </>
  )
}

// react-to-print nạp thêm một Image cho mỗi thẻ img. Tạo bản in trong
// tài liệu không hoạt động, chỉ gắn ảnh khi iframe đã sẵn sàng.
function printTemplate(article) {
  const inert = document.implementation.createHTMLDocument('')
  const copy = inert.importNode(article, true)
  for (const photo of copy.querySelectorAll('figure img')) photo.remove()
  return copy
}

function ReportPreview({ report, onClose, onRetry }) {
  const contentRef = useRef(null)
  const printRef = useRef(null)
  const job = useRef(null)
  const [failed, setFailed] = useState(null)
  const [printing, setPrinting] = useState(false)
  const [error, setError] = useState('')
  const incomplete = report.incomplete || failed?.size > 0
  const title = report.grouped ? 'Tong-hop-vi-pham' : 'Bien-ban-vi-pham'

  function cancelPrint(active) {
    if (!active) return
    clearTimeout(active.timer)
    active.controller.abort()
    active.frame?.remove()
    job.current = null
  }

  useEffect(() => {
    const controller = new AbortController()
    // Kể cả ô không có URL để không lệch số thứ tự giữa các hành vi.
    const photos = [...contentRef.current.querySelectorAll('figure')].map(node => node.querySelector('img'))
    checkImages(photos, controller.signal).then(errors => {
      if (!controller.signal.aborted) setFailed(errors)
    })
    return () => {
      controller.abort()
      cancelPrint(job.current)
    }
  }, [report])

  function finish(active, message = '') {
    if (!active || job.current !== active) return
    cancelPrint(active)
    setPrinting(false)
    setError(message)
  }

  const print = useReactToPrint({
    contentRef: printRef,
    ignoreGlobalStyles: true,
    pageStyle: paperStyles,
    printIframeProps: { referrerPolicy: 'no-referrer' },
    suppressErrors: true,
    preserveAfterPrint: true,
    // Kiểm tra ảnh trong chính iframe vì thư viện vẫn cho in khi tải trước thất bại.
    print: async frame => {
      const active = job.current
      if (!active || active.frame !== frame) return
      const figures = frame.contentDocument?.querySelectorAll('figure')
      if (!contentRef.current || figures?.length !== report.violations.length * 2) {
        finish(active, 'Không thể chuẩn bị đầy đủ nội dung bản in. Hãy thử lại.')
        return
      }
      const photos = [...contentRef.current.querySelectorAll('figure img')].map((source, index) => {
        const image = frame.contentDocument.createElement('img')
        image.referrerPolicy = 'no-referrer'
        image.alt = source.alt
        image.src = source.src
        figures[index].prepend(image)
        return image
      })
      const errors = await checkImages(photos, active.controller.signal)
      if (active.controller.signal.aborted) return
      if (errors.size || photos.length !== report.violations.length * 2) {
        finish(active, 'Chưa tải đủ ảnh trong bản in. ' + [...errors].map(imageLabel).join(', '))
        return
      }
      clearTimeout(active.timer)
      const originalTitle = document.title
      try {
        document.title = frame.contentDocument.title = title
        frame.contentWindow.print()
        finish(active)
      } catch {
        finish(active, 'Không thể mở hộp thoại in. Vui lòng thử lại.')
      } finally {
        document.title = originalTitle
      }
    },
  })

  function beginPrint() {
    if (!report.verified || !failed || failed.size || job.current) return
    const active = { controller: new AbortController() }
    job.current = active
    setError('')
    setPrinting(true)
    // Bao gồm cả thời gian react-to-print chờ tài nguyên trước khi gọi print().
    active.timer = setTimeout(() => {
      const photos = [...(active.frame?.contentDocument?.images ?? [])]
      const missing = photos.flatMap((img, i) => img.complete && img.naturalWidth ? [] : [imageLabel(i)])
      finish(active, 'Hết thời gian chờ bản in. Hãy thử lại. ' + missing.join(', '))
    }, imageWaitMs)
    try {
      printRef.current = printTemplate(contentRef.current)
      print()
      // react-to-print 3.3 tạo iframe đồng bộ khi không dùng onBeforePrint.
      active.frame = document.querySelector('iframe#printWindow')
    } catch {
      finish(active, 'Không thể mở bản in. Hãy thử lại.')
    } finally {
      printRef.current = null
    }
  }

  return (
    <ViolationDialog titleId="preview-title" className="tv-review-preview" onDismiss={onClose}>
      <style>{paperStyles}</style>
      <header className="tv-evidence-dialog__header">
        <h3 id="preview-title">{report.grouped ? 'Dự thảo tổng hợp lượt xe' : 'Xem trước biên bản A4'}</h3>
        <button className="tv-icon-button" type="button" aria-label="Đóng báo cáo" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <div className="tv-review-scroll" tabIndex={0} role="region" aria-label="Nội dung bản in">
        <article className="tv-paper" lang="vi" ref={contentRef}>
          <ReportDocument report={report} failed={failed} />
        </article>
      </div>
      <footer className="tv-review-footer">
        {incomplete && <p role="status">Chưa thể tạo báo cáo đầy đủ. Bản dự thảo đánh dấu các mục còn thiếu.</p>}
        {failed?.size > 0 && (
          <div role="alert" className="max-h-24 overflow-y-auto">
            <p>Chưa thể in vì thiếu hoặc không tải được ảnh. {[...failed].map(imageLabel).join(', ')}</p>
            <button className="tv-button tv-button-secondary" type="button" onClick={onRetry}>Thử tải lại</button>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="tv-review-actions">
          <span>Để lưu PDF, chọn “Save as PDF” trong hộp thoại in.</span>
          <button
            type="button"
            className="tv-button tv-button-primary"
            disabled={!report.verified || !failed || failed.size > 0 || printing}
            onClick={beginPrint}
          >
            <Printer size={16} />{!failed ? 'Đang tải ảnh…' : printing ? 'Đang mở bản in…' : 'In / Lưu PDF'}
          </button>
        </div>
      </footer>
    </ViolationDialog>
  )
}

export default function ViolationReportModal(props) {
  const key = props.group ? 'group-' + props.group.bundleId : 'event-' + props.item?.id
  return <ReportRequest key={key} {...props} />
}

function ReportRequest({ item, group, onClose }) {
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        // Chưa có API báo cáo nhóm. Không dùng bundleId thay cho ID vi phạm.
        const result = group
          ? groupReport(group)
          : singleReport(await getViolationReport(item.id, controller.signal), item)
        if (controller.signal.aborted) return
        if (!result.verified) {
          setError('Chưa đủ thông tin để xác minh mã vi phạm. Không thể in báo cáo.')
          return
        }
        setReport(result)
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err.isAxiosError || err.response
            ? requestMessage(err, 'Tải báo cáo')
            : 'Dữ liệu không khớp hoặc chưa thể xác minh hồ sơ. Không thể in báo cáo.')
        }
      }
    }
    if (!isMockMode && (group || item?.id)) load()
    return () => controller.abort()
  }, [attempt, item, group])

  if (report) return <ReportPreview report={report} onClose={onClose} onRetry={() => {
    setReport(null)
    setAttempt(attempt + 1)
  }} />
  return (
    <ViolationDialog titleId="report-title" className="tv-review-confirm" onDismiss={onClose}>
      <h3 id="report-title">Báo cáo vi phạm</h3>
      {isMockMode || (!group && !item?.id) ? <p>Chưa có dữ liệu báo cáo từ máy chủ.</p>
        : error ? <p role="alert">{error}</p> : <p role="status">Đang tải báo cáo…</p>}
      <div className="tv-review-actions">
        <button type="button" className="tv-button tv-button-secondary" onClick={onClose}>Đóng</button>
        {error && <button type="button" className="tv-button tv-button-primary" onClick={() => {
          setError('')
          setAttempt(attempt + 1)
        }}>Thử lại</button>}
      </div>
    </ViolationDialog>
  )
}
