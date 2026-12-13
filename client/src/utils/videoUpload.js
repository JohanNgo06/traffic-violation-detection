// Theo bộ lọc Multer và limits.fileSize của POST /sessions/upload.
export const MAX_VIDEO_BYTES = 500 * 1024 * 1024

export function videoFileError(file) {
  if (!file || !/^.+\.mp4$/i.test(file.name) || file.type !== 'video/mp4') {
    return 'Chỉ hỗ trợ tệp .mp4 có định dạng video/mp4. Hãy kiểm tra lại tệp đã chọn.'
  }
  if (!file.size) return 'Tệp video đang rỗng. Vui lòng chọn tệp khác.'
  if (file.size > MAX_VIDEO_BYTES) return 'Video vượt giới hạn 500 MiB. Vui lòng chọn tệp nhỏ hơn.'
  return null
}

export function readVideoInfo({ videoWidth, videoHeight, duration }) {
  if (![videoWidth, videoHeight, duration].every(value => Number.isFinite(value) && value > 0)) return null
  return { width: videoWidth, height: videoHeight, duration }
}
