import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { formatDate, formatNumber } from '../format.js'
import { GRAMS_PER_OZ as OZ } from '../units.js'

// Popularne gramatury sztabek
const SIZES = [
  { id: '5g', label: '5 g', grams: 5 },
  { id: '10g', label: '10 g', grams: 10 },
  { id: '25g', label: '25 g', grams: 25 },
  { id: 'oz', label: '1 uncja (31,1 g)', grams: OZ },
  { id: '50g', label: '50 g', grams: 50 },
  { id: '100g', label: '100 g', grams: 100 },
  { id: '250g', label: '250 g', grams: 250 },
]
const SIZE_KEY = 'finfrog_gold_size'

const pln = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' })

export default function GoldWidgets({ assetId, refreshKey }) {
  const [valuation, setValuation] = useState(null)
  const [error, setError] = useState('')
  const [sizeId, setSizeId] = useState(() => localStorage.getItem(SIZE_KEY) || 'oz')

  useEffect(() => {
    let cancelled = false
    api(`/assets/${assetId}/valuation`)
      .then((v) => !cancelled && (setValuation(v), setError('')))
      .catch((e) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
    }
  }, [assetId, refreshKey])

  function chooseSize(id) {
    setSizeId(id)
    localStorage.setItem(SIZE_KEY, id)
  }

  const size = SIZES.find((s) => s.id === sizeId) ?? SIZES[3]
  const perGram = valuation ? Number(valuation.price.price_per_gram) : null
  const grams = valuation ? Number(valuation.grams) : 0
  const warning = valuation?.price.warning || valuation?.warning

  return (
    <div className="widgets">
      <div className="card widget">
        <div className="widget-head">
          <h3>Kurs złota</h3>
          <select value={size.id} onChange={(e) => chooseSize(e.target.value)} aria-label="Gramatura">
            {SIZES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <div className="widget-value">{perGram !== null ? pln.format(perGram * size.grams) : error ? '—' : '…'}</div>
        <div className="widget-sub muted">
          {valuation
            ? `1 g = ${pln.format(perGram)} · NBP, notowanie z ${formatDate(valuation.price.date)}`
            : error || ' '}
        </div>
      </div>

      <div className="card widget">
        <div className="widget-head">
          <h3>Wartość portfela</h3>
        </div>
        <div className="widget-value accent">{valuation ? pln.format(Number(valuation.value)) : error ? '—' : '…'}</div>
        <div className="widget-sub muted">
          {valuation
            ? `${formatNumber(grams, 4)} g (${formatNumber(grams / OZ, 4)} oz) × ${pln.format(perGram)}/g`
            : ' '}
        </div>
      </div>

      {warning && <div className="alert widgets-alert">{warning}</div>}
    </div>
  )
}
