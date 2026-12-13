import { useCallback, useEffect, useRef, useState } from 'react'
import { LoaderCircle, LogIn, ScanLine, Search, TrafficCone, X } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { API_BASE_URL, isMockMode } from '../api/apiConfig.js'
import { lookupByPlate } from '../api/publicApi.js'
import PublicLookupResults from '../components/PublicLookupResults.jsx'
import { lookupFailure, lookupPlate, plateLimit, publicLookupResult } from '../services/publicLookup.js'
import ThemeMenu from '../theme/ThemeMenu.jsx'
import atlasUrl from '../assets/public-atlas.svg?url'
import './publicLookup.css'

function LookupForm({ value, onChange, onSubmit, busy, invalid, inputRef }) {
  return (
    <form className="tv-lookup-form" role="search" onSubmit={onSubmit}>
      <label className="sr-only" htmlFor="public-plate">Biển số xe</label>
      <div className="tv-lookup-box">
        <div className="tv-lookup-input">
          <ScanLine size={27} aria-hidden="true" strokeWidth={1.7} />
          <input
            id="public-plate" ref={inputRef} type="text" autoComplete="off"
            maxLength={plateLimit} autoCapitalize="characters" spellCheck={false}
            autoCorrect="off" enterKeyHint="search" value={value}
            aria-invalid={invalid} aria-describedby="plate-help"
            placeholder="Nhập biển số xe"
            onChange={event => onChange(event.target.value)}
          />
          {value && (
            <button type="button" aria-label="Xóa biển số" onClick={() => {
              onChange('')
              inputRef.current.focus()
            }}><X size={18} /></button>
          )}
        </div>
        <button className="tv-lookup-submit" type="submit" disabled={busy}>
          {busy ? <LoaderCircle size={20} aria-hidden="true" /> : <Search size={20} aria-hidden="true" />}
          {busy ? 'Đang tra cứu…' : 'Tra cứu vi phạm'}
        </button>
      </div>
      {invalid ? (
        <p id="plate-help" role="alert">Hãy nhập biển số hợp lệ, tối đa {plateLimit} ký tự. Không dùng UNKNOWN.</p>
      ) : (
        <p id="plate-help">Chấp nhận chữ thường, dấu chấm và dấu gạch ngang.</p>
      )}
    </form>
  )
}

export default function PublicLookupPage() {
  const [params, setParams] = useSearchParams()
  const [value, setValue] = useState('')
  const [result, setResult] = useState(null)
  const [invalid, setInvalid] = useState(false)
  const current = useRef(null)
  const input = useRef(null)
  const output = useRef(null)
  const busy = result?.state === 'loading'

  const search = useCallback(async raw => {
    const plate = lookupPlate(raw)
    if (plate && current.current?.plate === plate) return
    current.current?.controller.abort()
    setInvalid(!plate)
    if (!plate) {
      setResult(null)
      input.current?.focus()
      return
    }
    setValue(plate)
    if (isMockMode) {
      setResult({ state: 'mock' })
      return
    }
    const controller = new AbortController()
    current.current = { plate, controller }
    setResult({ state: 'loading' })
    try {
      const data = await lookupByPlate(plate, controller.signal)
      if (controller.signal.aborted) return
      setResult(publicLookupResult(data, plate, API_BASE_URL))
    } catch (error) {
      if (!controller.signal.aborted) setResult({ state: API_BASE_URL ? lookupFailure(error) : 'configuration' })
    } finally {
      if (current.current?.controller === controller) current.current = null
    }
  }, [])

  useEffect(() => {
    if (!params.has('plate')) return
    const values = params.getAll('plate')
    // Hủy lần lên lịch đầu khi StrictMode kiểm tra lại effect.
    const timer = setTimeout(() => search(values.length === 1 ? values[0] : ''), 0)
    return () => clearTimeout(timer)
  }, [params, search])

  useEffect(() => () => current.current?.controller.abort(), [])

  useEffect(() => {
    if (!result || busy) return
    output.current?.focus({ preventScroll: true })
    output.current?.scrollIntoView({ block: 'nearest' })
  }, [result, busy])

  function edit(next) {
    current.current?.controller.abort()
    current.current = null
    setValue(next)
    setInvalid(false)
    setResult(null)
    // Xóa biển trong liên kết PDF khi sửa. Không lưu lịch sử tra cứu vào URL.
    if (params.has('plate')) setParams({}, { replace: true })
  }

  return (
    <div className="tv-lookup" data-active={Boolean(result)}>
      <header className="tv-lookup-header">
        <div className="tv-lookup-brand">
          <span><TrafficCone size={23} strokeWidth={1.8} aria-hidden="true" /></span>
          Traffic Vision
        </div>
        <div className="tv-lookup-header__actions">
          <ThemeMenu />
          <Link to="/login"><LogIn size={17} aria-hidden="true" />Đăng nhập</Link>
        </div>
      </header>

      <main style={{ '--lookup-atlas': `url("${atlasUrl}")` }}>
        <div className="tv-lookup-search">
          <h1>Tra cứu phạt nguội</h1>
          <p>Xem vi phạm theo biển số xe. <span>Không cần đăng nhập.</span></p>
          <LookupForm value={value} onChange={edit} invalid={invalid} inputRef={input}
            busy={busy} onSubmit={event => {
              event.preventDefault()
              if (!busy) search(value)
            }} />
        </div>
        {result && (
          <section className="tv-lookup-output" aria-label="Kết quả tra cứu" tabIndex={-1}
            ref={output} aria-busy={busy}>
            <PublicLookupResults result={result} />
          </section>
        )}
      </main>

      <footer className="tv-lookup-footer">
        <strong>Traffic Vision</strong>
        <p>Công cụ tra cứu phục vụ đồ án. Thông tin chỉ có giá trị tham khảo.</p>
      </footer>
    </div>
  )
}
