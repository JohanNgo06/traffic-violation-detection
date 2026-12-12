import { useRef, useState } from 'react'
import { CheckCircle2, FileVideo2, LoaderCircle, Upload as UploadIcon, XCircle } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import axiosClient from '../api/axiosClient.js'
import RoiCanvas from '../components/RoiCanvas.jsx'

const emptyRoiConfig = {
  stopLine: [],
  redLightIntervals: [],
  lanes: [],
  speedConfig: {
    enabled: false,
    speedLimit: 40,
    distanceMeters: 10,
    measurementZone: [],
  },
}

function formatBytes(bytes) {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const value = bytes / (1024 ** index)
  return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`
}

function UploadPage() {
  const navigate = useNavigate()
  const inputRef = useRef(null)
  const [title, setTitle] = useState('')
  const [file, setFile] = useState(null)
  const [videoInfo, setVideoInfo] = useState(null)
  const [session, setSession] = useState(null)
  const [roiConfig, setRoiConfig] = useState(emptyRoiConfig)
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(null)

  const workflowSteps = [
    {
      id: 'upload',
      title: 'Tải video',
      description: 'Chọn video MP4',
      complete: Boolean(session),
      active: !session,
    },
    {
      id: 'roi',
      title: 'Thiết lập ROI',
      description: 'Vạch dừng, làn đường, tốc độ',
      complete: Boolean(session) && saving,
      active: Boolean(session) && !saving,
    },
    {
      id: 'analyze',
      title: 'Lưu & phân tích',
      description: 'Lưu cấu hình phiên',
      complete: false,
      active: saving,
    },
  ]

  function handleFileChange(event) {
    const selected = event.target.files?.[0]
    setSession(null)
    setMessage(null)
    setVideoInfo(null)

    if (!selected) {
      setFile(null)
      return
    }
    if (!selected.name.toLowerCase().endsWith('.mp4')) {
      setFile(null)
      event.target.value = ''
      setMessage({ type: 'error', text: 'Chỉ hỗ trợ video định dạng .mp4.' })
      return
    }
    if (selected.size === 0) {
      setFile(null)
      event.target.value = ''
      setMessage({ type: 'error', text: 'File video đang rỗng. Vui lòng chọn file khác.' })
      return
    }

    setFile(selected)
    const objectUrl = URL.createObjectURL(selected)
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.onloadedmetadata = () => {
      setVideoInfo({
        width: video.videoWidth,
        height: video.videoHeight,
        duration: Number.isFinite(video.duration) ? video.duration : null,
      })
      URL.revokeObjectURL(objectUrl)
    }
    video.onerror = () => URL.revokeObjectURL(objectUrl)
    video.src = objectUrl
  }

  async function handleUpload() {
    setMessage(null)
    if (!title.trim()) {
      setMessage({ type: 'error', text: 'Vui lòng nhập tên phiên giám sát.' })
      return
    }
    if (!file) {
      setMessage({ type: 'error', text: 'Vui lòng chọn một file video .mp4.' })
      return
    }

    const formData = new FormData()
    formData.append('video', file)
    formData.append('title', title.trim())

    setUploading(true)
    try {
      const { data } = await axiosClient.post('/sessions/upload', formData)
      if (!data?.session?._id) {
        throw new Error('Dữ liệu phiên tải lên không hợp lệ.')
      }
      setSession(data.session)
      setRoiConfig(emptyRoiConfig)
      setMessage({ type: 'success', text: 'Tải video thành công. Bạn có thể thiết lập vùng giám sát.' })
    } catch (error) {
      setMessage({ type: 'error', text: error.message || 'Tải video thất bại.' })
    } finally {
      setUploading(false)
    }
  }

  function validateRoi(config) {
    if (!config.stopLine || config.stopLine.length !== 2) {
      return 'Vui lòng thiết lập vạch dừng bằng 2 điểm.'
    }
    if (!config.lanes || config.lanes.length === 0) {
      return 'Vui lòng tạo ít nhất một vùng làn đường.'
    }
    const invalidLane = config.lanes.find((lane) =>
      !lane.laneName ||
      !lane.allowedVehicles?.length ||
      !lane.polygon ||
      lane.polygon.length < 3,
    )
    if (invalidLane) return 'Mỗi làn đường phải có tên, loại xe và ít nhất 3 điểm.'
    if (config.speedConfig?.enabled) {
      if (config.speedConfig.measurementZone?.length < 3) {
        return 'Vui lòng vẽ vùng đo tốc độ hoặc tắt phát hiện SPEEDING.'
      }
      if (!Number.isFinite(config.speedConfig.speedLimit) || config.speedConfig.speedLimit <= 0) {
        return 'Giới hạn tốc độ phải lớn hơn 0 km/h.'
      }
      if (!Number.isFinite(config.speedConfig.distanceMeters) || config.speedConfig.distanceMeters <= 0) {
        return 'Khoảng cách hiệu chuẩn phải lớn hơn 0 mét.'
      }
    }
    return null
  }

  async function handleSaveAndStart() {
    setMessage(null)
    const validationError = validateRoi(roiConfig)
    if (validationError) {
      setMessage({ type: 'error', text: validationError })
      return
    }

    setSaving(true)
    try {
      await axiosClient.put(`/sessions/${session._id}/config`, { roiConfig })
      const { data } = await axiosClient.post(`/sessions/${session._id}/start`)
      if (!data?.streamUrl) {
        throw new Error('Backend không trả về địa chỉ luồng phân tích.')
      }
      navigate(`/monitor/${session._id}`, {
        state: { streamUrl: data.streamUrl, sessionStatus: data.session?.status },
      })
    } catch (error) {
      setMessage({ type: 'error', text: error.message || 'Không thể lưu cấu hình và bắt đầu phân tích.' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="tv-upload-page">
      <header className="tv-upload-heading">
        <div>
          <p className="tv-upload-heading__kicker">Thiết lập phiên</p>
          <h2 className="tv-upload-heading__title">Tải video &amp; Thiết lập ROI</h2>
          <p className="tv-upload-heading__description">
            Chuẩn bị video và vùng giám sát trước khi bắt đầu phân tích.
          </p>
        </div>
        {session && (
          <div className="tv-upload-session-chip">
            <span aria-hidden="true" />
            {title || 'Phiên chưa đặt tên'}
          </div>
        )}
      </header>

      <ol aria-label="Quy trình thiết lập phiên giám sát" className="tv-upload-workflow">
        {workflowSteps.map((step, index) => (
          <li
            aria-current={step.active ? 'step' : undefined}
            className={`tv-upload-workflow__step${step.active ? ' is-active' : ''}${step.complete ? ' is-complete' : ''}`}
            key={step.id}
          >
            <span className="tv-upload-workflow__marker">
              {step.complete ? <CheckCircle2 aria-hidden="true" size={16} /> : `0${index + 1}`}
            </span>
            <span className="tv-upload-workflow__copy">
              <span>{step.title}</span>
              <small>{step.description}</small>
            </span>
          </li>
        ))}
      </ol>

      {message && (
        <div
          className={`tv-upload-feedback tv-upload-feedback--${message.type}`}
          role={message.type === 'success' ? 'status' : 'alert'}
        >
          {message.type === 'success' ? <CheckCircle2 aria-hidden="true" size={18} /> : <XCircle aria-hidden="true" size={18} />}
          <span>{message.text}</span>
        </div>
      )}

      {!session && (
        <section aria-label="Thông tin video" className="tv-upload-card tv-upload-form">
          <div className="tv-upload-name-field">
            <label htmlFor="sessionTitle">
              Tên phiên giám sát
            </label>
            <input
              className="tv-upload-title-input"
              id="sessionTitle"
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Ví dụ: Camera nút giao Nguyễn Trãi"
              value={title}
            />

            <input
              accept=".mp4,video/mp4"
              className="hidden"
              onChange={handleFileChange}
              ref={inputRef}
              type="file"
            />
            <button
              className={`tv-upload-file-button${file ? ' has-file' : ''}`}
              onClick={() => inputRef.current?.click()}
              type="button"
            >
              <span className="tv-upload-file-button__icon"><FileVideo2 aria-hidden="true" size={24} /></span>
              <span className="tv-upload-file-button__title">{file ? 'Chọn file video khác' : 'Chọn video MP4'}</span>
              <span className="tv-upload-file-button__hint">Chọn tệp từ thiết bị · Hỗ trợ .mp4</span>
            </button>
          </div>

          <div className="tv-upload-file-panel">
            <div className="tv-upload-file-panel__heading">
              <FileVideo2 aria-hidden="true" size={17} />
              <h3>Thông tin file</h3>
            </div>
            {file ? (
              <div className="tv-upload-file-details">
                <InfoRow label="Tên file" value={file.name} />
                <InfoRow label="Dung lượng" value={formatBytes(file.size)} />
                {videoInfo && (
                  <>
                    <InfoRow label="Độ phân giải" value={`${videoInfo.width} × ${videoInfo.height}`} />
                    {videoInfo.duration && (
                      <InfoRow label="Thời lượng" value={`${Math.round(videoInfo.duration)} giây`} />
                    )}
                  </>
                )}
              </div>
            ) : (
              <div className="tv-upload-file-empty">
                <span>Chưa có tệp được chọn</span>
                <small>Thông số video sẽ hiển thị sau khi chọn file.</small>
              </div>
            )}
          </div>

          <div className="tv-upload-actions">
            <button
              className="tv-upload-primary"
              disabled={uploading}
              onClick={handleUpload}
              type="button"
            >
              {uploading ? <LoaderCircle className="animate-spin" size={17} /> : <UploadIcon size={17} />}
              {uploading ? 'Đang tải video...' : 'Tải video lên'}
            </button>
          </div>
        </section>
      )}

      {session && (
        <section aria-label="Thiết lập vùng giám sát" className="tv-upload-card tv-upload-roi-card">
          <div className="tv-upload-session-heading">
            <div>
              <p>Phiên giám sát</p>
              <h3>{title || 'Phiên chưa đặt tên'}</h3>
              {session.width && session.height && (
                <p className="tv-upload-session-heading__dimensions">Khung hình gốc: {session.width} × {session.height}px</p>
              )}
            </div>
            <button
              className="tv-upload-secondary"
              onClick={() => setSession(null)}
              type="button"
            >
              Tải video khác
            </button>
          </div>

          <RoiCanvas session={session} onConfigChange={setRoiConfig} />

          <div className="tv-upload-actions tv-upload-actions--end">
            <button
              className="tv-upload-primary"
              disabled={saving}
              onClick={handleSaveAndStart}
              type="button"
            >
              {saving ? <LoaderCircle className="animate-spin" size={17} /> : <CheckCircle2 size={17} />}
              {saving ? 'Đang lưu & khởi động...' : 'Lưu & Bắt đầu phân tích'}
            </button>
          </div>
        </section>
      )}
    </div>
  )
}

function InfoRow({ label, value }) {
  return (
    <div className="tv-upload-file-row">
      <span>{label}</span>
      <span>{value}</span>
    </div>
  )
}

export default UploadPage
