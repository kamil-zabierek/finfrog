import { useState } from 'react'
import { api } from '../api.js'

const pln = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' })
const pct = new Intl.NumberFormat('pl-PL', { style: 'percent', maximumFractionDigits: 1 })
const toNum = (v) => String(v ?? '').replace(/\s/g, '').replace(',', '.')
const sumField = (records, key) => records.reduce((s, r) => s + (Number(r.values[key]) || 0), 0)

// Kwota kredytu – jedyne ustawienie potrzebne do wyliczenia „Pozostało do spłaty”.
// Pozostałe dane kredytu (okres, marża…) są w sekcjach informacji zakładki.
function AmountForm({ settings, onSave, onCancel }) {
  const [amount, setAmount] = useState(settings?.amount ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await onSave({ ...settings, amount: toNum(amount) })
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <form className="row" onSubmit={submit}>
      <label className="grow-label">
        Kwota kredytu (zł)
        <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" required autoFocus />
      </label>
      {onCancel && (
        <button type="button" className="btn ghost" onClick={onCancel}>
          Anuluj
        </button>
      )}
      <button className="btn" disabled={busy}>
        Zapisz
      </button>
      {error && <div className="alert">{error}</div>}
    </form>
  )
}

export default function MortgagePanel({ asset, records, onUpdate }) {
  const settings = asset.settings
  const [editing, setEditing] = useState(!settings?.amount)

  async function saveSettings(newSettings) {
    const updated = await api(`/assets/${asset.id}`, {
      method: 'PUT',
      body: { name: asset.name, fields: asset.fields, valuation: asset.valuation, settings: newSettings },
    })
    onUpdate(updated)
    setEditing(false)
  }

  const capitalKey = settings?.capital_key ?? 'rata'
  const interestKey = settings?.interest_key ?? 'odsetki'
  const fieldKeys = new Set(asset.fields.map((f) => f.key))
  const missing = [capitalKey, interestKey].filter((k) => !fieldKeys.has(k))

  const amount = Number(settings?.amount) || 0
  const capitalPaid = records ? sumField(records, capitalKey) : 0
  const interestPaid = records ? sumField(records, interestKey) : 0
  const remaining = Math.max(0, amount - capitalPaid)
  const progress = amount ? Math.min(1, capitalPaid / amount) : 0

  return (
    <div className="card">
      <h3>Podsumowanie</h3>
      {editing ? (
        <AmountForm settings={settings} onSave={saveSettings} onCancel={settings?.amount ? () => setEditing(false) : null} />
      ) : missing.length > 0 ? (
        <div className="alert">Brakuje pól „{missing.join('”, „')}” (kapitał i odsetki) w konfiguracji zakładki.</div>
      ) : (
        <>
          <div className="mortgage-stats">
            <div>
              <div className="muted small">Pozostało do spłaty</div>
              <div className="widget-value accent">{records ? pln.format(remaining) : '…'}</div>
            </div>
            <div>
              <div className="muted small">
                Kwota kredytu{' '}
                <button className="icon-btn tiny" onClick={() => setEditing(true)} title="Zmień kwotę kredytu" aria-label="Zmień kwotę kredytu">
                  ✎
                </button>
              </div>
              <div className="stat">{pln.format(amount)}</div>
            </div>
            <div>
              <div className="muted small">Spłacony kapitał</div>
              <div className="stat">{records ? pln.format(capitalPaid) : '…'}</div>
            </div>
            <div>
              <div className="muted small">Zapłacone odsetki</div>
              <div className="stat">{records ? pln.format(interestPaid) : '…'}</div>
            </div>
            <div>
              <div className="muted small">Zapłacono łącznie</div>
              <div className="stat">{records ? pln.format(capitalPaid + interestPaid) : '…'}</div>
            </div>
          </div>
          <div
            className="progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            aria-label="Spłacona część kapitału"
          >
            <div className="progress-bar" style={{ width: `${progress * 100}%` }} />
          </div>
          <div className="muted small">Spłacono {pct.format(progress)} kapitału · wg wpisanych spłat</div>
        </>
      )}
    </div>
  )
}
