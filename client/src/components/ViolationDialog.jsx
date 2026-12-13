import { useEffect, useLayoutEffect, useRef } from 'react'

// Khi Tab ở hai đầu, Chrome có thể chuyển focus lên thanh địa chỉ.
function wrapTab(event) {
  const dialog = event.currentTarget
  if (event.key !== 'Tab' || event.defaultPrevented || event.target.closest('dialog') !== dialog) return
  const controls = [...dialog.querySelectorAll('button, input, select, textarea, a[href], [tabindex]')]
    .filter(node => node.tabIndex >= 0 && !node.matches(':disabled') && node.getClientRects().length)
  const first = controls[0]
  const last = controls.at(-1)
  if (!first) {
    event.preventDefault()
  } else if (event.target === (event.shiftKey ? first : last)) {
    event.preventDefault()
    const next = event.shiftKey ? last : first
    next.focus()
  }
}

export default function ViolationDialog({ titleId, descriptionId, className, initialFocus, onDismiss, children }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    initialFocus?.current?.focus()
    return () => dialog.close()
  }, [initialFocus])

  // Focus có thể rời nút khi nút bị khóa trong lúc lưu hoặc in.
  useEffect(() => {
    function handleEscape(event) {
      if (event.key !== 'Escape' || event.defaultPrevented || ref.current?.querySelector('dialog[open]')) return
      event.preventDefault()
      if (!event.repeat) onDismiss()
    }
    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [onDismiss])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      closedby="none"
      onKeyDown={wrapTab}
      className={`tv-review-dialog ${className}`}
      onCancel={event => {
        event.stopPropagation()
        event.preventDefault()
        onDismiss()
      }}
    >
      {children}
    </dialog>
  )
}
