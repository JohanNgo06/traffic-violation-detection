import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CheckCircle2, FileVideo2, LoaderCircle, Upload as UploadIcon, XCircle } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import axiosClient from '../api/axiosClient.js'
import { isMockMode, services } from '../api/apiConfig.js'
import { matchesSession, saveAndStart, writeErrorMessage } from '../services/sessionProcessing.js'
import RoiCanvas from '../components/RoiCanvas.jsx'
import { buildRoiPayload, createEmptyRoiDraft, validateRoiDraft } from '../utils/roiGeometry.js'
import { readVideoInfo, videoFileError } from '../utils/videoUpload.js'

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
  const operation = useRef(null)
  const currentSessionId = useRef(null)
  const [title, setTitle] = useState('')
  const [file, setFile] = useState(null)
  const [videoInfo, setVideoInfo] = useState(null)
  const [session, setSession] = useState(null)
  const [frameStatus, setFrameStatus] = useState('loading')
  const [roiConfig, setRoiConfig] = useState(createEmptyRoiDraft)
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(null)

  useLayoutEffect(() => () => {
    operation.current?.abort()
    operation.current = null
    currentSessionId.current = null
  }, [])

  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    let released = false
    function release() {
      if (released) return
      released = true
      video.onloadedmetadata = null
      video.onerror = null
      video.removeAttribute('src')
      URL.revokeObjectURL(url)
    }
    function unreadable() {
      if (released) return
      release()
      setFile(null)
      if (inputRef.current) inputRef.current.value = ''
      setMessage({
        type: 'error',
        text: 'Không đọc được thông tin video. Tệp có thể bị hỏng hoặc trình duyệt không hỗ trợ bộ mã hóa này. Hãy chọn video MP4 khác.',
      })
    }
    video.preload = 'metadata'
    video.onloadedmetadata = () => {
      if (released) return
      const info = readVideoInfo(video)
      if (!info) return unreadable()
      setVideoInfo(info)
      release()
    }
    video.onerror = unreadable
    video.src = url
    return release
  }, [file])

  function changeVideo() {
    if (operation.current) return
    currentSessionId.current = null
    setSession(null)
    setMessage(null)
    setFile(null)
    setVideoInfo(null)
  }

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
      description: 'Chọn các luật và cấu hình vùng',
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
    if (operation.current) return
    const selected = event.target.files?.[0]
    setSession(null)
    setMessage(null)
    setVideoInfo(null)

    if (!selected) {
      setFile(null)
      return
    }
    const error = videoFileError(selected)
    if (error) {
      setFile(null)
      event.target.value = ''
      setMessage({ type: 'error', text: error })
      return
    }

    setFile(selected)
  }

  async function handleUpload() {
    if (isMockMode || operation.current) return
    setMessage(null)
    if (!file || !videoInfo) return

    const submittedTitle = title.trim() || file.name
    const formData = new FormData()
    formData.append('video', file)
    formData.append('title', submittedTitle)

    // Mỗi controller vừa nhận diện thao tác, vừa hủy chờ khi rời trang.
    const request = new AbortController()
    operation.current = request
    setUploading(true)
    try {
      const { data } = await axiosClient.post('/sessions/upload', formData, { signal: request.signal })
      if (operation.current !== request) return
      const id = data?.session?._id
      if (typeof id !== 'string' || !/^[\w-]+$/.test(id) || !matchesSession(data, id)) {
        throw new Error('Chưa xác nhận được phiên tải lên. Hãy kiểm tra Video của tôi trước khi thử lại.')
      }
      currentSessionId.current = id
      setFrameStatus('loading')
      setSession({ ...data.session, title: submittedTitle })
      setRoiConfig(createEmptyRoiDraft())
      setMessage({ type: 'success', text: 'Tải video thành công. Bạn có thể thiết lập vùng giám sát.' })
    } catch (error) {
      if (operation.current === request) {
        const connection = error.isAxiosError && !error.response ? 'Mất kết nối khi tải video. ' : ''
        setMessage({ type: 'error', text: connection + writeErrorMessage(error) })
      }
    } finally {
      if (operation.current === request) {
        operation.current = null
        setUploading(false)
      }
    }
  }

  function validateRoi(config) {
    const width = Number(session?.width) || 1280
    const height = Number(session?.height) || 720
    return validateRoiDraft(config, width, height, videoInfo?.duration, true)
  }

  async function handleSaveAndStart() {
    if (isMockMode || operation.current || frameStatus !== 'ready') return
    setMessage(null)
    const validationError = validateRoi(roiConfig)
    if (validationError) {
      setMessage({ type: 'error', text: validationError })
      return
    }
    const sessionId = session?._id
    if (!sessionId || sessionId !== currentSessionId.current) return
    const roiPayload = structuredClone(buildRoiPayload(roiConfig))
    const request = new AbortController()
    operation.current = request
    setSaving(true)
    try {
      const data = await saveAndStart(
        axiosClient, sessionId, roiPayload, request.signal, () => currentSessionId.current,
      )
      if (!data || operation.current !== request || currentSessionId.current !== sessionId) return
      navigate(`/monitor/${sessionId}`, {
        state: {
          sessionId,
          streamUrl: services.streamUrl(data.streamUrl, sessionId),
          sessionStatus: data.session?.status,
        },
      })
    } catch (error) {
      if (operation.current === request) setMessage({ type: 'error', text: writeErrorMessage(error) })
    } finally {
      if (operation.current === request) {
        operation.current = null
        setSaving(false)
      }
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
        {isMockMode ? <span className="tv-mode-badge">Dữ liệu mô phỏng</span> : session && (
          <div className="tv-upload-session-chip">
            <span aria-hidden="true" />
            {session.title}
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

      {isMockMode && (
        <p className="tv-upload-feedback text-traffic-secondary" role="status">
          Chế độ mô phỏng chưa hỗ trợ tải video lên, lưu ROI lên máy chủ hoặc chạy AI.
          Bạn có thể thử công cụ ROI và Demo Preset trên khung trống tại máy này.
        </p>
      )}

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
              disabled={uploading}
              onChange={(event) => { if (!operation.current) setTitle(event.target.value) }}
              placeholder="Để trống để dùng tên tệp"
              value={title}
            />

            <input
              accept=".mp4,video/mp4"
              aria-label="Tệp video MP4"
              className="hidden"
              disabled={uploading}
              onChange={handleFileChange}
              ref={inputRef}
              type="file"
            />
            <button
              className={`tv-upload-file-button${file ? ' has-file' : ''}`}
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
              type="button"
            >
              <span className="tv-upload-file-button__icon"><FileVideo2 aria-hidden="true" size={24} /></span>
              <span className="tv-upload-file-button__title">{file ? 'Chọn file video khác' : 'Chọn video MP4'}</span>
              <span className="tv-upload-file-button__hint">Định dạng .mp4 · Tối đa 500 MiB</span>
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
                {!videoInfo && <p role="status">Đang đọc thông tin video…</p>}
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

          <div className="tv-upload-actions flex-wrap gap-3">
            {isMockMode && (
              <button
                className="tv-upload-secondary"
                type="button"
                onClick={() => {
                  setMessage(null)
                  setSession({ title: title.trim() || 'ROI cục bộ' })
                }}
              >
                Thử ROI cục bộ
              </button>
            )}
            <button
              className="tv-upload-primary"
              disabled={isMockMode || uploading || !videoInfo}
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
              <p>{isMockMode ? 'Khung thử cục bộ' : 'Phiên giám sát'}</p>
              <h3>{session.title}</h3>
              {session.width && session.height && (
                <p className="tv-upload-session-heading__dimensions">Khung hình gốc: {session.width} × {session.height}px</p>
              )}
            </div>
            <button
              className="tv-upload-secondary"
              disabled={saving}
              onClick={changeVideo}
              type="button"
            >
              {isMockMode ? 'Quay lại' : 'Tải video khác'}
            </button>
          </div>

          <RoiCanvas
            locked={saving}
            localPreview={isMockMode}
            frameStatus={frameStatus}
            onFrameStatus={setFrameStatus}
            duration={isMockMode ? undefined : videoInfo?.duration}
            session={session}
            onConfigChange={setRoiConfig}
          />

          <div className="tv-upload-actions tv-upload-actions--end">
            <button
              className="tv-upload-primary"
              disabled={isMockMode || saving || frameStatus !== 'ready'}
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
