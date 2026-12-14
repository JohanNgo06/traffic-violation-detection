import { useEffect, useRef, useState } from 'react'
import { Check, Monitor, Moon, Sun } from 'lucide-react'
import { useTheme } from './useTheme.js'

const options = [
  { value: 'light', label: 'Sáng', Icon: Sun },
  { value: 'dark', label: 'Tối', Icon: Moon },
  { value: 'system', label: 'Theo hệ thống', Icon: Monitor },
]

export default function ThemeMenu({ className = '' }) {
  const { preference, setTheme } = useTheme()
  const [open, setOpen] = useState(false)
  const root = useRef(null)
  const trigger = useRef(null)
  const menu = useRef(null)
  const selected = options.find(option => option.value === preference) ?? options[1]
  const SelectedIcon = selected.Icon

  useEffect(() => {
    if (open) menu.current?.querySelector('[aria-checked="true"]')?.focus()
  }, [open])

  useEffect(() => {
    function dismissOutside(event) {
      if (!root.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismissOutside)
    return () => document.removeEventListener('pointerdown', dismissOutside)
  }, [])

  function handleMenuKeyDown(event) {
    const items = [...menu.current.querySelectorAll('[role="menuitemradio"]')]
    const index = items.indexOf(document.activeElement)
    if (event.key === 'Escape') {
      event.preventDefault()
      setOpen(false)
      trigger.current.focus()
      return
    }
    let next = null
    if (event.key === 'ArrowDown') next = (index + 1) % items.length
    if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length
    if (event.key === 'Home') next = 0
    if (event.key === 'End') next = items.length - 1
    if (next !== null) {
      event.preventDefault()
      items[next].focus()
    }
  }

  return (
    <div className={`tv-theme-menu ${className}`} ref={root}>
      <button
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`Giao diện: ${selected.label}`}
        className="tv-theme-trigger tv-interactive"
        onClick={() => setOpen(value => !value)}
        ref={trigger}
        title={`Giao diện: ${selected.label}`}
        type="button"
      >
        <SelectedIcon aria-hidden="true" size={18} />
        <span className="tv-theme-trigger__label">Giao diện</span>
      </button>
      {open && (
        <div
          aria-label="Chọn giao diện"
          className="tv-theme-popup"
          onKeyDown={handleMenuKeyDown}
          onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget) &&
                event.relatedTarget !== trigger.current) setOpen(false)
          }}
          ref={menu}
          role="menu"
        >
          {options.map(({ value, label, Icon }) => (
            <button
              aria-checked={preference === value}
              className="tv-theme-option"
              key={value}
              onClick={() => {
                setTheme(value)
                setOpen(false)
                trigger.current.focus()
              }}
              role="menuitemradio"
              title={label}
              type="button"
            >
              <Icon aria-hidden="true" size={17} />
              <span>{label}</span>
              {preference === value && <Check aria-hidden="true" className="tv-theme-option__check" size={16} />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
