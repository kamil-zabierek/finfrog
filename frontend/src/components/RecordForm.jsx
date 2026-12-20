import { useState } from 'react'
import { formatNumber, today } from '../format.js'
import { MASS_UNITS, convertMass, readMass, unitShort } from '../units.js'

function emptyValue(f) {
  if (f.type === 'date') return today()
  if (f.type === 'year') return String(new Date().getFullYear())
  if (f.type === 'month') return today().slice(0, 7)
  if (f.type === 'mass') return { amount: '', unit: f.unit || 'g' }
  return ''
}

function initialValue(f, raw) {
  if (f.type === 'mass') return readMass(f, raw)
  return raw ?? ''
}

// Pola wyliczane (typ „total”) nie są wpisywane
const inputFields = (fields) => fields.filter((f) => f.type !== 'total' && f.type !== 'difference')
const emptyValues = (fields) => Object.fromEntries(inputFields(fields).map((f) => [f.key, emptyValue(f)]))

// Do API: puste pole masy wysyłamy jako null, żeby zadziałała walidacja „wymagane”
function toPayload(fields, values) {
  return Object.fromEntries(
    inputFields(fields).map((f) => {
      const v = values[f.key]
      if (f.type === 'mass') return [f.key, String(v?.amount ?? '').trim() === '' ? null : v]
      return [f.key, v]
    }),
  )
}

function MassInput({ field, value, onChange }) {
  const v = value ?? emptyValue(field)
  const target = field.convert_to || 'g'
  const converted = String(v.amount).trim() !== '' ? convertMass(v.amount, v.unit, target) : null
  return (
    <>
      <span className="mass-input">
        <input
          type="text"
          inputMode="decimal"
          placeholder="0"
          value={v.amount}
          onChange={(e) => onChange({ ...v, amount: e.target.value })}
          required={field.required}
        />
        <select value={v.unit} onChange={(e) => onChange({ ...v, unit: e.target.value })} aria-label={`${field.label} – jednostka`}>
          {MASS_UNITS.map((u) => (
            <option key={u.value} value={u.value}>
              {u.short}
            </option>
          ))}
        </select>
      </span>
      <span className="hint">
        {converted !== null && v.unit !== target ? `= ${formatNumber(converted, 4)} ${unitShort(target)}` : ' '}
      </span>
    </>
  )
}

export default function RecordForm({ fields, initial, onSubmit, onCancel, submitLabel }) {
  const [values, setValues] = useState(() =>
    initial ? Object.fromEntries(inputFields(fields).map((f) => [f.key, initialValue(f, initial[f.key])])) : emptyValues(fields),
  )
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const set = (key, value) => setValues((v) => ({ ...v, [key]: value }))

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await onSubmit(toPayload(fields, values))
      if (!initial) setValues(emptyValues(fields))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="record-form" onSubmit={submit}>
      <div className="record-fields">
        {inputFields(fields).map((f) => (
          <label key={f.key} className={f.type === 'text' ? 'grow' : f.type === 'mass' ? 'mass' : ''}>
            <span>
              {f.label}
              {f.required && <span className="req"> *</span>}
            </span>
            {f.type === 'mass' ? (
              <MassInput field={f} value={values[f.key]} onChange={(v) => set(f.key, v)} />
            ) : (
              <input
                type={f.type === 'date' ? 'date' : f.type === 'month' ? 'month' : 'text'}
                inputMode={f.type === 'number' ? 'decimal' : f.type === 'year' ? 'numeric' : undefined}
                placeholder={f.type === 'number' ? '0,00' : f.type === 'year' ? 'RRRR' : ''}
                maxLength={f.type === 'year' ? 4 : undefined}
                value={values[f.key] ?? ''}
                onChange={(e) => set(f.key, e.target.value)}
                required={f.required}
              />
            )}
          </label>
        ))}
        <div className="record-actions">
          <button className="btn" disabled={busy}>
            {submitLabel}
          </button>
          {onCancel && (
            <button type="button" className="btn ghost" onClick={onCancel}>
              Anuluj
            </button>
          )}
        </div>
      </div>
      {error && <div className="alert">{error}</div>}
    </form>
  )
}
