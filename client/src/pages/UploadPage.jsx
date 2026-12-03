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
      navigate(`/monitor/${session._id}`, { state: { streamUrl: data.streamUrl } })
    } catch (error) {
      setMessage({ type: 'error', text: error.message || 'Không thể lưu cấu hình và bắt đầu phân tích.' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <section className="overflow-hidden rounded-2xl border border-white/[0.07] bg-gradient-to-br from-[#101d31] via-[#0d1727] to-[#0b1422] p-5 sm:p-7">
        <div>
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-blue-300">
            <span className="h-px w-5 bg-blue-400/70" />
            Quản lý dữ liệu
          </div>
          <h2 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">Tải video &amp; Thiết lập ROI</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">
            Tải video, kẻ vạch dừng, xác định làn đường và tạo vùng đo tốc độ cho phiên giám sát.
          </p>
        </div>
      </section>

      {message && (
        <div
          className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${message.type === 'success' ? 'border-emerald-400/20 bg-emerald-400/[0.07] text-emerald-200' : 'border-rose-400/20 bg-rose-400/[0.07] text-rose-200'}`}
          role={message.type === 'success' ? 'status' : 'alert'}
        >
          {message.type === 'success' ? <CheckCircle2 className="mt-0.5 shrink-0" size={17} /> : <XCircle className="mt-0.5 shrink-0" size={17} />}
          <span>{message.text}</span>
        </div>
      )}

      {!session && (
        <section className="grid gap-5 rounded-2xl border border-white/[0.07] bg-[#0c1523] p-5 lg:grid-cols-[1fr_1.15fr]">
          <div>
            <label className="block text-sm font-medium text-slate-300" htmlFor="sessionTitle">
              Tên phiên giám sát
            </label>
            <input
              className="mt-2 w-full rounded-xl border border-slate-700/80 bg-[#08111e] px-4 py-3 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-blue-400/70 focus:ring-4 focus:ring-blue-500/10"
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
              className="mt-4 flex min-h-36 w-full flex-col items-center justify-center rounded-2xl border border-dashed border-slate-700/80 bg-white/[0.018] text-slate-400 transition hover:border-blue-400/40 hover:bg-blue-400/[0.035]"
              onClick={() => inputRef.current?.click()}
              type="button"
            >
              <FileVideo2 className="mb-3 text-blue-300" size={28} />
              <span className="text-sm font-medium text-slate-300">{file ? 'Chọn file video khác' : 'Chọn video MP4'}</span>
              <span className="mt-1 text-xs text-slate-600">Chỉ hỗ trợ định dạng .mp4</span>
            </button>
          </div>

          <div className="rounded-2xl border border-white/[0.06] bg-white/[0.018] p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">Thông tin file</p>
            {file ? (
              <div className="mt-4 space-y-3">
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
              <div className="mt-4 flex h-32 items-center justify-center rounded-xl border border-dashed border-slate-800 text-xs text-slate-600">
                Chưa chọn video
              </div>
            )}
          </div>

          <div className="lg:col-span-2">
            <button
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-500 px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-400 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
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
        <section className="space-y-5 rounded-2xl border border-white/[0.07] bg-[#0c1523] p-4 sm:p-5">
          <div className="flex flex-col justify-between gap-3 border-b border-white/[0.06] pb-4 sm:flex-row sm:items-center">
            <div>
              <p className="text-xs text-slate-500">Phiên giám sát</p>
              <h3 className="mt-1 text-lg font-semibold text-white">{title || 'Phiên chưa đặt tên'}</h3>
              {session.width && session.height && (
                <p className="mt-1 text-xs text-slate-500">Khung hình gốc: {session.width} × {session.height}px</p>
              )}
            </div>
            <button
              className="rounded-xl border border-white/[0.08] px-3 py-2 text-xs text-slate-400 transition hover:border-rose-400/20 hover:text-rose-200"
              onClick={() => setSession(null)}
              type="button"
            >
              Tải video khác
            </button>
          </div>

          <RoiCanvas session={session} onConfigChange={setRoiConfig} />

          <div className="flex justify-end border-t border-white/[0.06] pt-5">
            <button
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-500 px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-400 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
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
    <div className="flex items-start justify-between gap-4 rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2.5">
      <span className="shrink-0 text-xs text-slate-500">{label}</span>
      <span className="max-w-[70%] break-all text-right text-xs font-medium text-slate-300">{value}</span>
    </div>
  )
}

export default UploadPage
