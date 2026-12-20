import { useState } from 'react'
import Modal from './Modal.jsx'
import { MASS_UNITS } from '../units.js'

const TYPES = [
  { value: 'date', label: 'Data' },
  { value: 'number', label: 'Liczba' },
  { value: 'text', label: 'Tekst' },
  { value: 'mass', label: 'Masa' },
  { value: 'year', label: 'Rok' },
  { value: 'month', label: 'Miesiąc' },
  { value: 'total', label: 'Suma pól liczbowych' },
  { value: 'difference', label: 'Różnica (1. pole liczbowe − pozostałe)' },
]

const summable = (type) => ['number', 'mass', 'total', 'difference'].includes(type)
const computedType = (type) => type === 'total' || type === 'difference'

const DEFAULT_FIELDS = [
  { key: 'data', label: 'Data', type: 'date', required: true, sum: false },
  { key: 'kwota', label: 'Kwota', type: 'number', required: true, sum: true },
]

function slugify(label) {
  let s = label
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 30)
  if (!/^[a-z]/.test(s)) s = ('pole_' + s).replace(/_+$/, '')
  return s
}

function uniqueKey(base, used) {
  let key = base
  for (let i = 2; used.has(key); i++) key = `${base}_${i}`
  return key
}

export default function AssetEditor({ asset, categories = [], canMoveLeft, canMoveRight, onMove, onSave, onDelete, onClose }) {
  const [name, setName] = useState(asset?.name ?? '')
  const [fields, setFields] = useState(() => (asset ? asset.fields : DEFAULT_FIELDS).map((f) => ({ ...f })))
  const [valuation, setValuation] = useState(asset?.valuation ?? '')
  const [category, setCategory] = useState(asset?.category ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const update = (i, patch) => setFields((fs) => fs.map((f, j) => (j === i ? { ...f, ...patch } : f)))
  const remove = (i) => setFields((fs) => fs.filter((_, j) => j !== i))
  const move = (i, d) =>
    setFields((fs) => {
      const out = [...fs]
      ;[out[i], out[i + d]] = [out[i + d], out[i]]
      return out
    })
  const add = () => setFields((fs) => [...fs, { label: '', type: 'text', required: false, sum: false }])

  async function save(e) {
    e.preventDefault()
    // Klucze dawnych pól też są zajęte, żeby nowe pole nie „odziedziczyło” starych danych
    const used = new Set([...(asset?.fields ?? []), ...fields].map((f) => f.key).filter(Boolean))
    const payload = fields.map((f) => {
      const key = f.key || uniqueKey(slugify(f.label), used)
      used.add(key)
      return {
        key,
        label: f.label.trim(),
        type: f.type,
        required: !!f.required,
        sum: summable(f.type) && !!f.sum,
        ...(f.type === 'mass' ? { unit: f.unit || 'g', convert_to: f.convert_to || 'g' } : {}),
      }
    })
    setBusy(true)
    setError('')
    try {
      await onSave({ name: name.trim(), fields: payload, valuation: valuation || null, category: category.trim() })
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  async function handleDelete() {
    if (!window.confirm(`Usunąć zakładkę „${asset.name}” razem ze wszystkimi rekordami? Tego nie da się cofnąć.`)) return
    try {
      await onDelete(asset)
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <Modal title={asset ? `Konfiguracja: ${asset.name}` : 'Nowa zakładka'} onClose={onClose} wide>
      <form className="stack" onSubmit={save}>
        <label>
          Nazwa zakładki
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required autoFocus placeholder="np. Obligacje" />
        </label>

        <div>
          <div className="fields-head">
            <strong>Pola rekordu</strong>
            <span className="muted small">Zmiana typu pola nie przekształca już zapisanych danych. Pole „Masa” dostaje dodatkową, wyliczaną kolumnę w wybranej jednostce.</span>
          </div>
          <table className="fields-table">
            <thead>
              <tr>
                <th>Nazwa pola</th>
                <th>Typ</th>
                <th title="Pole wymagane">Wymagane</th>
                <th title="Dla masy: jednostka domyślna przy wpisywaniu i jednostka kolumny wyliczanej">Jednostki</th>
                <th title="Pokazuj sumę kolumny">Suma</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {fields.map((f, i) => (
                <tr key={f.key || `new-${i}`}>
                  <td>
                    <input value={f.label} onChange={(e) => update(i, { label: e.target.value })} maxLength={60} required placeholder="np. Kwota" />
                  </td>
                  <td>
                    <select
                      value={f.type}
                      onChange={(e) => {
                        const type = e.target.value
                        update(i, type === 'mass' ? { type, unit: f.unit || 'g', convert_to: f.convert_to || 'g', sum: true } : { type })
                      }}
                    >
                      {TYPES.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="center-cell">
                    <input type="checkbox" checked={!computedType(f.type) && !!f.required} disabled={computedType(f.type)} onChange={(e) => update(i, { required: e.target.checked })} />
                  </td>
                  <td className="units-cell">
                    {f.type === 'mass' ? (
                      <span className="row nowrap">
                        <select value={f.unit || 'g'} onChange={(e) => update(i, { unit: e.target.value })} title="Domyślna jednostka przy wpisywaniu" aria-label="Domyślna jednostka">
                          {MASS_UNITS.map((u) => (
                            <option key={u.value} value={u.value}>
                              {u.short}
                            </option>
                          ))}
                        </select>
                        <span className="muted">→</span>
                        <select value={f.convert_to || 'g'} onChange={(e) => update(i, { convert_to: e.target.value })} title="Przeliczaj na (kolumna wyliczana)" aria-label="Przeliczaj na">
                          {MASS_UNITS.map((u) => (
                            <option key={u.value} value={u.value}>
                              {u.short}
                            </option>
                          ))}
                        </select>
                      </span>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td className="center-cell">
                    <input type="checkbox" checked={summable(f.type) && !!f.sum} disabled={!summable(f.type)} onChange={(e) => update(i, { sum: e.target.checked })} />
                  </td>
                  <td className="row-tools">
                    <button type="button" className="icon-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label="W górę">
                      ↑
                    </button>
                    <button type="button" className="icon-btn" disabled={i === fields.length - 1} onClick={() => move(i, 1)} aria-label="W dół">
                      ↓
                    </button>
                    <button type="button" className="icon-btn danger" onClick={() => remove(i)} aria-label="Usuń pole">
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" className="btn ghost small" onClick={add}>
            + Dodaj pole
          </button>
        </div>

        <label>
          Kategoria w menu (opcjonalnie)
          <input
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            list="asset-categories"
            maxLength={50}
            placeholder="np. Oszczędności – zakładki z tą samą kategorią tworzą rozwijane menu"
          />
          <datalist id="asset-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>


        <label>
          Wycena rynkowa
          <select value={valuation} onChange={(e) => setValuation(e.target.value)}>
            <option value="">Brak</option>
            <option value="gold">Złoto – kurs NBP × suma pola „Masa”</option>
            <option value="manual">Wyceny ręczne – wartość portfela na dzień + wykres</option>
            <option value="mortgage">Kredyt – dane kredytu i podsumowanie spłat</option>
            <option value="budget">Budżet miesięczny – pozycje × miesiące (rachunki)</option>
            <option value="income">Dochód – wykres wszystkich kolumn w czasie</option>
            <option value="shared">Udostępnione – sekcje informacji oznaczone do udostępnienia</option>
          </select>
        </label>
        {valuation === 'gold' && !fields.some((f) => f.type === 'mass') && (
          <div className="muted small">Wycena złota potrzebuje pola typu „Masa”.</div>
        )}

        {error && <div className="alert">{error}</div>}

        <div className="row">
          {asset && (
            <>
              <button type="button" className="btn ghost" disabled={!canMoveLeft} onClick={() => onMove(-1)} title="Przesuń wcześniej (w obrębie kategorii, jeśli ją ma)">
                ← Przesuń
              </button>
              <button type="button" className="btn ghost" disabled={!canMoveRight} onClick={() => onMove(1)} title="Przesuń dalej (w obrębie kategorii, jeśli ją ma)">
                Przesuń →
              </button>
              <button type="button" className="btn danger" onClick={handleDelete}>
                Usuń zakładkę
              </button>
            </>
          )}
          <div className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>
            Anuluj
          </button>
          <button className="btn" disabled={busy}>
            Zapisz
          </button>
        </div>
      </form>
    </Modal>
  )
}
