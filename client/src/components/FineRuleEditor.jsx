import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, Check, PencilLine, X } from 'lucide-react'
import { getFineRules, updateFineRule } from '../api/fineRuleApi.js'
import { checkDraft, draftFor, moneyFields, ruleLabels, saveFineRule, typeName } from '../services/fineRuleData.js'
import { formatVnd, vehicleLabels, violationLabels } from '../utils/violation.js'
import ViolationDialog from './ViolationDialog.jsx'

function changeError(status) {
  if (status === 403) return 'Tài khoản không có quyền cập nhật quy tắc này.'
  if ([404, 405, 501].includes(status)) return 'Máy chủ chưa hỗ trợ cập nhật hoặc quy tắc không còn tồn tại.'
  if ([409, 412].includes(status)) return 'Quy tắc đã thay đổi. Hãy đối chiếu lại bảng giá trước khi lưu.'
  if ([400, 422].includes(status)) return 'Máy chủ từ chối dữ liệu. Hãy kiểm tra các mức phạt và căn cứ pháp lý.'
  return 'Chưa xác nhận được thay đổi. Hãy kiểm tra lại trước khi gửi tiếp.'
}

function Comparison({ rule, payload, changed }) {
  function display(item, field) {
    if (field === 'decreeClause') return item[field].trim() ? item[field] : 'Chưa có căn cứ'
    return formatVnd(item[field]) ?? 'Chưa xác định'
  }
  return (
    <table className="tv-rule-changes">
      <thead><tr><th>Trường</th><th>Hiện tại</th><th>Sau khi lưu</th></tr></thead>
      <tbody>
        {Object.entries(ruleLabels).map(([field, label]) => (
          <tr key={field} data-changed={changed.includes(field)}>
            <th scope="row">{label}{changed.includes(field) && <span>Đã sửa</span>}</th>
            <td>{display(rule, field)}</td>
            <td>{display(payload, field)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export default function FineRuleEditor({ rule, list, onClose, onSaved }) {
  const [draft, setDraft] = useState(() => draftFor(rule))
  const [step, setStep] = useState('edit')
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState(null)
  const inFlight = useRef(null)
  useLayoutEffect(() => () => inFlight.current?.abort(), [])
  const first = useRef(null)
  const back = useRef(null)
  const { dirty, payload, changed, errors } = checkDraft(draft, rule)
  const comparing = step === 'confirm'
  const discarding = step === 'discard'
  const title = comparing ? 'Đối chiếu thay đổi' : discarding ? 'Bỏ chỉnh sửa chưa lưu?' : 'Sửa quy tắc xử phạt'
  const canSave = payload && changed.length && failure !== 403

  useLayoutEffect(() => {
    const target = step === 'edit' ? first.current : back.current
    target?.focus({ preventScroll: true })
  }, [step])

  function close() {
    onClose(failure === 403)
  }

  function dismiss() {
    if (inFlight.current) return
    if (step !== 'edit') setStep('edit')
    else if (dirty) setStep('discard')
    else close()
  }

  function change(field, value) {
    if (failure !== 403) setFailure(null)
    setDraft(current => ({ ...current, [field]: value }))
  }

  async function confirm() {
    if (inFlight.current || !comparing || !canSave) return
    const controller = new AbortController()
    inFlight.current = controller
    setSaving(true)
    try {
      const refreshed = await saveFineRule(rule, draft, list, updateFineRule, getFineRules, controller.signal)
      if (!controller.signal.aborted) onSaved(refreshed)
    } catch (error) {
      if (controller.signal.aborted) return
      setFailure(error.response?.status ?? 'unknown')
      setStep('edit')
    } finally {
      if (!controller.signal.aborted) setSaving(false)
      inFlight.current = null
    }
  }

  return (
    <ViolationDialog className="tv-rule-dialog" titleId="rule-title" onDismiss={dismiss}>
      <header>
        <PencilLine size={21} aria-hidden="true" />
        <div>
          <h2 id="rule-title">{title}</h2>
          <p>{typeName(violationLabels, rule.violationType)} · {typeName(vehicleLabels, rule.vehicleType)}</p>
        </div>
        <button type="button" aria-label="Đóng" disabled={saving} onClick={dismiss}><X size={19} /></button>
      </header>
      <div className="tv-rule-fields" key={step}>
        {discarding ? (
          <p>Các mức phạt và căn cứ pháp lý bạn vừa sửa sẽ không được lưu.</p>
        ) : comparing ? (
          <Comparison rule={rule} payload={payload} changed={changed} />
        ) : (
          <>
            {failure && <p className="tv-rule-error" role="alert">{changeError(failure)}</p>}
            <div className="tv-rule-amounts">
              {moneyFields.map(field => (
                <label key={field} data-field={field}>
                  {ruleLabels[field]}
                  <span>
                    <input
                      ref={field === 'minFine' ? first : null}
                      type="text" inputMode="numeric" autoComplete="off" name={field}
                      aria-label={ruleLabels[field]} aria-describedby={`hint-${field}`}
                      aria-invalid={Boolean(errors[field])} value={draft[field]}
                      onChange={event => change(field, event.target.value)}
                    />
                    <span>đ</span>
                  </span>
                  <small id={`hint-${field}`} data-error={Boolean(errors[field])}>
                    {errors[field] || formatVnd(draft[field])}
                  </small>
                </label>
              ))}
            </div>
            <label className="tv-rule-clause-input">
              Căn cứ pháp lý
              <textarea name="decreeClause" rows={4} value={draft.decreeClause}
                placeholder="Nhập căn cứ pháp lý nếu đã xác minh"
                onChange={event => change('decreeClause', event.target.value)} />
            </label>
          </>
        )}
      </div>
      <footer>
        <button type="button" ref={back} className="tv-button tv-button-secondary" onClick={dismiss} disabled={saving}>
          {discarding ? 'Tiếp tục sửa' : comparing ? 'Quay lại' : 'Hủy'}
        </button>
        {discarding ? (
          <button type="button" className="tv-button tv-button-danger" onClick={close}>Bỏ chỉnh sửa</button>
        ) : comparing ? (
          <button type="button" className="tv-button tv-button-primary" onClick={confirm} disabled={saving}>
            <Check size={16} />{saving ? 'Đang lưu…' : 'Xác nhận lưu'}
          </button>
        ) : (
          <button type="button" className="tv-button tv-button-primary" onClick={() => setStep('confirm')} disabled={!canSave}>
            Lưu thay đổi <ArrowRight size={16} />
          </button>
        )}
      </footer>
    </ViolationDialog>
  )
}
