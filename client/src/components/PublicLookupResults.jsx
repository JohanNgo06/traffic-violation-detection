import { useState } from 'react'
import {
  CalendarClock, CarFront, CircleAlert, CircleCheck, ImageOff, MapPin,
  Scale, Search, SearchX, X, ZoomIn,
} from 'lucide-react'
import { formatVnd } from '../utils/violation.js'
import ViolationDialog from './ViolationDialog.jsx'

const messages = {
  loading: ['Đang tra cứu…', 'Vui lòng chờ trong giây lát.'],
  empty: ['Không tìm thấy dữ liệu vi phạm', 'Kiểm tra lại biển số nếu bạn muốn tra cứu lần nữa.'],
  restricted: ['Không thể xem thông tin này', 'Dữ liệu không khả dụng để tra cứu công khai.'],
  rejected: ['Biển số chưa hợp lệ', 'Kiểm tra lại biển số và thử lại.'],
  unsupported: ['Đang chờ tích hợp Backend V2', 'Tính năng tra cứu công khai chưa khả dụng. Vui lòng quay lại sau.'],
  mock: ['Chế độ mô phỏng', 'Tra cứu công khai chưa khả dụng trong chế độ này.'],
  limited: ['Quá nhiều lượt tra cứu', 'Vui lòng đợi một lúc trước khi thử lại.'],
  configuration: ['Chưa cấu hình API', 'Địa chỉ dịch vụ tra cứu chưa được cấu hình hợp lệ.'],
  offline: ['Không kết nối được máy chủ', 'Kiểm tra kết nối mạng và thử lại.'],
  failed: ['Chưa thể tra cứu', 'Máy chủ đang gặp sự cố. Vui lòng thử lại sau.'],
  conflict: ['Thông tin xử lý chưa nhất quán', 'Trạng thái nộp phạt chưa khớp với số liệu tổng hợp. Vui lòng tra cứu lại sau.'],
  partial: ['Dữ liệu tra cứu chưa đầy đủ', 'Chưa thể xác nhận tình trạng xử lý của phương tiện. Vui lòng thử lại sau.'],
  invalid: ['Chưa thể hiển thị kết quả', 'Dữ liệu trả về chưa đầy đủ hoặc không khớp với biển số.'],
}

function PublicEvidence({ url, title }) {
  const [failed, setFailed] = useState(false)
  const [zoom, setZoom] = useState(false)
  if (!url || failed) {
    return (
      <div className="tv-lookup-missing">
        <ImageOff size={22} aria-hidden="true" />
        {failed ? 'Không tải được ảnh' : 'Chưa có ảnh công khai'}
      </div>
    )
  }
  return (
    <>
      <button className="tv-lookup-photo" type="button" aria-label={`Phóng to ảnh bằng chứng ${title}`}
        onClick={() => setZoom(true)}>
        <img src={url} alt={`Bằng chứng ${title}`} loading="lazy" referrerPolicy="no-referrer"
          onError={() => setFailed(true)} />
        <span><ZoomIn size={17} aria-hidden="true" /></span>
      </button>
      {zoom && (
        <ViolationDialog className="tv-lookup-zoom" titleId="lookup-photo-title" onDismiss={() => setZoom(false)}>
          <header>
            <h2 id="lookup-photo-title">{title}</h2>
            <button type="button" aria-label="Đóng ảnh" onClick={() => setZoom(false)}><X size={21} /></button>
          </header>
          <img src={url} alt={`Bằng chứng ${title}`} referrerPolicy="no-referrer" onError={() => setFailed(true)} />
        </ViolationDialog>
      )}
    </>
  )
}

function Record({ item, plate }) {
  return (
    <article className="tv-lookup-record" data-type={item.type}>
      <PublicEvidence url={item.photo} title={item.title} />
      <div>
        <div className="tv-lookup-record-head">
          <h3>{item.title}</h3>
          <strong>{formatVnd(item.fine) ?? 'Chưa xác định mức phạt'}</strong>
        </div>
        <p><CarFront size={16} aria-hidden="true" />{plate}{item.vehicle && ` · ${item.vehicle}`}</p>
        {item.occurred && <p><CalendarClock size={16} aria-hidden="true" />{item.occurred}</p>}
        {item.location && <p><MapPin size={16} aria-hidden="true" />{item.location}</p>}
        {item.basis && <p className="tv-lookup-law"><Scale size={16} aria-hidden="true" />{item.basis}</p>}
        <div className="tv-lookup-status">{item.status ?? 'Chưa xác định trạng thái xử lý'}</div>
      </div>
    </article>
  )
}

export default function PublicLookupResults({ result }) {
  const { state, plate, vehicle, count, amount, updated, records } = result
  if (state !== 'ready') {
    const [title, detail] = messages[state]
    const Icon = state === 'loading' ? Search : state === 'empty' ? SearchX : CircleAlert
    return (
      <div className="tv-lookup-message" role="status">
        <Icon size={25} aria-hidden="true" />
        <div>
          <h2>{title}{state === 'empty' && ` cho biển số ${plate}`}</h2>
          <p>{detail}</p>
        </div>
      </div>
    )
  }
  return (
    <>
      <div className="tv-lookup-summary">
        <div>
          <h2>{plate}</h2>
          {vehicle && <p>{vehicle}</p>}
        </div>
        <dl>
          <div><dt>Lỗi chưa xử lý</dt><dd>{count?.toLocaleString('vi-VN') ?? 'Chưa xác định'}</dd></div>
          <div><dt>Tiền phạt chưa xử lý</dt><dd>{formatVnd(amount) ?? 'Chưa xác định'}</dd></div>
        </dl>
      </div>
      {updated && <p className="tv-lookup-updated">Cập nhật lúc {updated}</p>}
      {count === 0 && (
        <p className="tv-lookup-clear" role="status"><CircleCheck size={19} />Không có vi phạm chưa xử lý.</p>
      )}
      {records.map((item, index) => <Record key={index} item={item} plate={plate} />)}
    </>
  )
}
