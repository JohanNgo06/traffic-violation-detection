export const imageWaitMs = 15_000

// Một hạn chờ chung cho cả bản in, không nhân theo số ảnh. Chỉ giữ vị trí lỗi.
export function checkImages(images, signal, timeout = imageWaitMs) {
  return new Promise(resolve => {
    const pending = new Set(images.keys())
    const failed = new Set()
    let timer
    function finish() {
      clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      for (const index of pending) failed.add(index)
      pending.clear()
      resolve(failed)
    }
    if (signal.aborted || !images.length) return finish()
    signal.addEventListener('abort', finish, { once: true })
    timer = setTimeout(finish, timeout)
    images.forEach(async (image, index) => {
      try {
        if (image) await image.decode()
        if (pending.has(index) && (!image?.naturalWidth || !image.naturalHeight)) failed.add(index)
      } catch {
        if (pending.has(index)) failed.add(index)
      }
      if (pending.delete(index) && !pending.size) finish()
    })
  })
}

export function imageLabel(index) {
  const label = index % 2 ? 'Ảnh phương tiện' : 'Ảnh toàn cảnh'
  return `Hành vi ${Math.floor(index / 2) + 1} · ${label}`
}
