import { useEffect, useMemo, useRef, useState } from 'react'
import { formatDate } from '../format.js'

const DAY = 86400000
const RANGE_KEY = 'finfrog_chart_range'
const RANGES = [
  { id: 'year', label: 'Ostatnie 12 mies.' },
  { id: 'all', label: 'Od początku' },
]
const HEIGHT = 280
const M = { top: 16, right: 20, bottom: 30, left: 64 }

const pln = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN', maximumFractionDigits: 2 })
const plnAxis = new Intl.NumberFormat('pl-PL', { notation: 'compact', maximumFractionDigits: 1 })
const pct = new Intl.NumberFormat('pl-PL', { style: 'percent', maximumFractionDigits: 2, signDisplay: 'exceptZero' })
const signed = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN', signDisplay: 'exceptZero' })
const monthFmt = new Intl.DateTimeFormat('pl-PL', { month: 'short', year: 'numeric', timeZone: 'UTC' })

const toTime = (iso) => Date.parse(`${iso}T00:00:00Z`)
const toIso = (t) => new Date(t).toISOString().slice(0, 10)

function niceStep(range, target) {
  const raw = range / target
  const mag = 10 ** Math.floor(Math.log10(raw))
  const n = raw / mag
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag
}

// Pole daty i pole kwoty wpłaty z konfiguracji zakładki
function depositFields(fields) {
  const date = fields.find((f) => f.type === 'date')
  const numbers = fields.filter((f) => f.type === 'number')
  return { date, amount: numbers.find((f) => f.sum) ?? numbers[0] }
}

function buildSeries(fields, entries = [], snapshots = []) {
  const { date, amount } = depositFields(fields)
  const deposits = []
  if (date && amount) {
    const byDay = new Map()
    for (const r of entries) {
      const d = r.values[date.key]
      const v = Number(r.values[amount.key])
      if (d && Number.isFinite(v)) byDay.set(d, (byDay.get(d) ?? 0) + v)
    }
    let total = 0
    for (const d of [...byDay.keys()].sort()) {
      total += byDay.get(d)
      deposits.push({ t: toTime(d), v: total })
    }
  }
  const values = snapshots
    .map((r) => ({ t: toTime(r.values.data), v: Number(r.values.wartosc) }))
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.v))
    .sort((a, b) => a.t - b.t)
  return { deposits, values, missingFields: !date || !amount }
}

// Suma wpłat na dany dzień (wartość schodkowa)
function depositAt(deposits, t) {
  let v = null
  for (const p of deposits) {
    if (p.t <= t) v = p.v
    else break
  }
  return v
}

// XIRR – roczna stopa zwrotu dla przepływów o dowolnych datach (jak XIRR w Excelu).
// flows: [{ t, a }], wpłaty ujemne, wartość końcowa dodatnia. Bisekcja – NPV maleje wraz ze stopą.
function xirr(flows) {
  if (flows.length < 2) return null
  const t0 = flows[0].t
  const npv = (r) => flows.reduce((sum, f) => sum + f.a / (1 + r) ** ((f.t - t0) / (365.25 * DAY)), 0)
  let lo = -0.99
  let hi = 10
  if (npv(lo) < 0 || npv(hi) > 0) return null
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2
    if (npv(mid) > 0) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

// Pojedyncze wpłaty (z serii narastającej) w przedziale (from, to]
const depositFlows = (deposits, from, to) =>
  deposits
    .map((p, i) => ({ t: p.t, a: p.v - (i ? deposits[i - 1].v : 0) }))
    .filter((f) => f.t > from && f.t <= to && f.a !== 0)

// Zwrot roczny dla zakresu: od początku albo od wyceny sprzed ~12 miesięcy do ostatniej wyceny
function annualReturn(deposits, values, range) {
  const end = values.at(-1)
  if (!end || !deposits.length) return null
  let start = null
  let flows
  if (range === 'year') {
    const e = new Date(end.t)
    const yearAgo = Date.UTC(e.getUTCFullYear() - 1, e.getUTCMonth(), e.getUTCDate())
    // wycena najbliższa dacie sprzed roku (maks. miesiąc różnicy)
    for (const p of values)
      if (p.t < end.t && Math.abs(p.t - yearAgo) <= 31 * DAY && (!start || Math.abs(p.t - yearAgo) < Math.abs(start.t - yearAgo)))
        start = p
    if (!start) return null
    flows = [{ t: start.t, a: -start.v }, ...depositFlows(deposits, start.t, end.t).map((f) => ({ t: f.t, a: -f.a }))]
  } else {
    flows = depositFlows(deposits, -Infinity, end.t).map((f) => ({ t: f.t, a: -f.a }))
    if (!flows.length) return null
  }
  if (end.t - flows[0].t < 30 * DAY) return null // za krótki okres, żeby liczyć w skali roku
  flows.push({ t: end.t, a: end.v })
  const rate = xirr(flows)
  return rate === null ? null : { rate, from: flows[0].t, to: end.t }
}

function useWidth(ref) {
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return width
}

export default function PortfolioChart({ fields, entries, snapshots }) {
  const wrapRef = useRef(null)
  const width = useWidth(wrapRef)
  const [hoverT, setHoverT] = useState(null)
  const [range, setRange] = useState(() => (localStorage.getItem(RANGE_KEY) === 'year' ? 'year' : 'all'))

  function chooseRange(r) {
    setRange(r)
    setHoverT(null)
    localStorage.setItem(RANGE_KEY, r)
  }

  const { deposits, values, missingFields } = useMemo(
    () => buildSeries(fields, entries, snapshots),
    [fields, entries, snapshots],
  )

  const lastDeposit = deposits.at(-1)
  const lastValue = values.at(-1)
  const result = lastValue && lastDeposit ? lastValue.v - (depositAt(deposits, lastValue.t) ?? 0) : null
  const resultBase = lastValue ? depositAt(deposits, lastValue.t) : null
  const annual = useMemo(() => annualReturn(deposits, values, range), [deposits, values, range])

  const loading = !entries || !snapshots
  const empty = deposits.length === 0 && values.length === 0

  // Zakres osi X: od początku albo ostatnie 12 miesięcy (do dziś lub ostatniej daty w danych)
  const allT = [...deposits, ...values].map((p) => p.t)
  const todayT = toTime(new Date().toLocaleDateString('sv-SE'))
  let t0, t1
  if (range === 'year') {
    t1 = Math.max(todayT, ...allT)
    const e = new Date(t1)
    t0 = Date.UTC(e.getUTCFullYear() - 1, e.getUTCMonth(), e.getUTCDate())
  } else {
    t0 = Math.min(...allT)
    t1 = Math.max(...allT)
    if (t0 === t1) {
      t0 -= 15 * DAY
      t1 += 15 * DAY
    }
  }

  // Punkty widoczne w zakresie. Wpłaty startują od sumy z początku zakresu,
  // wartość portfela – od ostatniej wyceny sprzed zakresu (linia przycięta do wykresu).
  const startDeposit = depositAt(deposits, t0)
  const visDeposits = [
    ...(range === 'year' && startDeposit !== null ? [{ t: t0, v: startDeposit }] : []),
    ...deposits.filter((p) => p.t >= t0 && (range !== 'year' || p.t > t0)),
  ]
  const prevValue = range === 'year' ? values.filter((p) => p.t < t0).at(-1) : null
  const inValues = values.filter((p) => p.t >= t0)
  const visValues = prevValue ? [prevValue, ...inValues] : inValues
  const emptyRange = visDeposits.length === 0 && inValues.length === 0

  // Skala Y: od zera dla całej historii, przybliżona dla roku
  const inRange = [...visDeposits, ...inValues].map((p) => p.v)
  if (prevValue && inValues.length) {
    // wartość linii na lewej krawędzi (interpolacja do początku zakresu)
    const n = inValues[0]
    inRange.push(prevValue.v + ((n.v - prevValue.v) * (t0 - prevValue.t)) / (n.t - prevValue.t))
  } else if (prevValue) inRange.push(prevValue.v)
  const maxV = Math.max(0, ...inRange)
  const minV = inRange.length ? Math.min(...inRange) : 0
  const yStep = niceStep(range === 'year' ? Math.max(maxV - minV, maxV * 0.05, 1) : maxV || 1, 4)
  const yMin = range === 'year' ? Math.max(0, Math.floor((minV - (maxV - minV) * 0.05) / yStep) * yStep) : 0
  const yMax = Math.max(yMin + yStep, Math.ceil((maxV + (maxV - yMin) * 0.05 || 1) / yStep) * yStep)
  const plotW = Math.max(0, width - M.left - M.right)
  const plotH = HEIGHT - M.top - M.bottom
  const x = (t) => M.left + ((t - t0) / (t1 - t0)) * plotW
  const y = (v) => M.top + plotH - ((v - yMin) / (yMax - yMin)) * plotH

  const yTicks = []
  for (let v = yMin; v <= yMax + 1e-9; v += yStep) yTicks.push(v)

  // Ticki osi X: początki miesięcy, przerzedzone do szerokości wykresu
  const xTicks = useMemo(() => {
    if (!Number.isFinite(t0) || !Number.isFinite(t1)) return []
    const months = []
    const d = new Date(t0)
    let cur = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)
    while (cur <= t1) {
      months.push(cur)
      const c = new Date(cur)
      cur = Date.UTC(c.getUTCFullYear(), c.getUTCMonth() + 1, 1)
    }
    const maxLabels = Math.max(2, Math.floor(plotW / 90))
    const every = Math.ceil(months.length / maxLabels) || 1
    const picked = months.filter((_, i) => i % every === 0)
    return picked.length ? picked : [t0, t1]
  }, [t0, t1, plotW])

  // Wpłaty – linia schodkowa przedłużona do końca osi
  const depositPath = visDeposits.length
    ? visDeposits
        .map((p, i) => (i === 0 ? `M${x(p.t)},${y(p.v)}` : `H${x(p.t)}V${y(p.v)}`))
        .join('') + `H${x(t1)}`
    : ''
  const valuePath = visValues.map((p, i) => `${i ? 'L' : 'M'}${x(p.t)},${y(p.v)}`).join('')

  // Crosshair przyciąga się do najbliższej daty z danymi w zakresie
  const snapTimes = [...new Set([...visDeposits, ...inValues].map((p) => p.t))].sort((a, b) => a - b)
  function onMove(e) {
    const rect = e.currentTarget.getBoundingClientRect()
    const px = e.clientX - rect.left
    let best = null
    for (const t of snapTimes) if (best === null || Math.abs(x(t) - px) < Math.abs(x(best) - px)) best = t
    setHoverT(best)
  }
  function onKey(e) {
    if (!snapTimes.length) return
    const i = hoverT === null ? -1 : snapTimes.indexOf(hoverT)
    if (e.key === 'ArrowRight') setHoverT(snapTimes[Math.min(snapTimes.length - 1, i + 1)])
    else if (e.key === 'ArrowLeft') setHoverT(snapTimes[Math.max(0, i <= 0 ? 0 : i - 1)])
    else return
    e.preventDefault()
  }

  const hoverDeposit = hoverT !== null ? depositAt(deposits, hoverT) : null
  const hoverValue = hoverT !== null ? values.find((p) => p.t === hoverT)?.v ?? null : null
  const tipLeft = hoverT !== null && x(hoverT) > M.left + plotW / 2

  return (
    <div className="card chart-card">
      <div className="chart-summary">
        <div>
          <div className="muted small">Suma wpłat</div>
          <div className="stat">{lastDeposit ? pln.format(lastDeposit.v) : '—'}</div>
        </div>
        <div>
          <div className="muted small">Wartość portfela{lastValue ? ` (${formatDate(toIso(lastValue.t))})` : ''}</div>
          <div className="stat">{lastValue ? pln.format(lastValue.v) : '—'}</div>
        </div>
        <div>
          <div className="muted small">Wynik na dzień ostatniej wyceny</div>
          <div className="stat">
            {result !== null ? signed.format(result) : '—'}
            {result !== null && resultBase ? <span className="muted small"> ({pct.format(result / resultBase)})</span> : null}
          </div>
        </div>
        <div
          title={
            'XIRR – roczna stopa zwrotu uwzględniająca daty i kwoty wszystkich wpłat (jak funkcja XIRR w Excelu). ' +
            (range === 'year'
              ? 'Liczona od wyceny sprzed ok. 12 miesięcy do ostatniej wyceny.'
              : 'Liczona od pierwszej wpłaty do ostatniej wyceny.') +
            ' Przed podatkiem.'
          }
        >
          <div className="muted small">Zwrot roczny (XIRR){range === 'year' ? ' – 12 mies.' : ''}</div>
          <div className="stat">
            {annual ? pct.format(annual.rate) : '—'}
            {annual ? (
              <span className="muted small">
                {' '}
                {formatDate(toIso(annual.from))} – {formatDate(toIso(annual.to))}
              </span>
            ) : null}
          </div>
        </div>
        <div className="spacer" />
        <div className="segmented" role="group" aria-label="Zakres wykresu">
          {RANGES.map((r) => (
            <button key={r.id} className={range === r.id ? 'active' : ''} aria-pressed={range === r.id} onClick={() => chooseRange(r.id)}>
              {r.label}
            </button>
          ))}
        </div>
      </div>
      <div className="chart-legend-row">
        <div className="chart-legend" aria-hidden="true">
          <span>
            <i className="key key-1" /> Suma wpłat
          </span>
          <span>
            <i className="key key-2" /> Wartość portfela
          </span>
        </div>
      </div>

      <div className="chart-wrap" ref={wrapRef}>
        {loading ? (
          <div className="chart-empty muted">Ładowanie…</div>
        ) : empty || emptyRange ? (
          <div className="chart-empty muted">
            {missingFields
              ? 'Wykres potrzebuje pola daty i pola liczbowego z kwotą wpłaty.'
              : empty
                ? 'Dodaj wpłaty i wyceny portfela, żeby zobaczyć wykres.'
                : 'Brak danych z ostatnich 12 miesięcy.'}
          </div>
        ) : (
          width > 0 && (
            <svg
              width={width}
              height={HEIGHT}
              className="chart"
              role="img"
              aria-label="Wykres: suma wpłat i wartość portfela w czasie. Dokładne wartości są w tabelach poniżej."
              tabIndex={0}
              onMouseMove={onMove}
              onMouseLeave={() => setHoverT(null)}
              onKeyDown={onKey}
              onBlur={() => setHoverT(null)}
            >
              {yTicks.map((v) => (
                <g key={v}>
                  <line className="grid" x1={M.left} x2={M.left + plotW} y1={y(v)} y2={y(v)} />
                  <text className="axis" x={M.left - 8} y={y(v)} dy="0.32em" textAnchor="end">
                    {plnAxis.format(v)} zł
                  </text>
                </g>
              ))}
              {xTicks.map((t) => (
                <text key={t} className="axis" x={x(t)} y={HEIGHT - 8} textAnchor="middle">
                  {monthFmt.format(t)}
                </text>
              ))}

              <defs>
                <clipPath id="plot-clip">
                  <rect x={M.left} y={M.top - 6} width={plotW} height={plotH + 12} />
                </clipPath>
              </defs>
              <g clipPath="url(#plot-clip)">
                {depositPath && <path className="line line-1" d={depositPath} />}
                {valuePath && <path className="line line-2" d={valuePath} />}
              </g>
              {inValues.map((p) => (
                <circle key={p.t} className="dot dot-2" cx={x(p.t)} cy={y(p.v)} r={4} />
              ))}

              {hoverT !== null && (
                <g className="crosshair">
                  <line x1={x(hoverT)} x2={x(hoverT)} y1={M.top} y2={M.top + plotH} />
                  {hoverDeposit !== null && <circle className="dot dot-1" cx={x(hoverT)} cy={y(hoverDeposit)} r={5} />}
                  {hoverValue !== null && <circle className="dot dot-2" cx={x(hoverT)} cy={y(hoverValue)} r={5} />}
                </g>
              )}
            </svg>
          )
        )}

        {hoverT !== null && (
          <div
            className="chart-tip"
            style={tipLeft ? { right: width - x(hoverT) + 12 } : { left: x(hoverT) + 12 }}
            role="status"
          >
            <div className="tip-date">{formatDate(toIso(hoverT))}</div>
            <div className="tip-row">
              <i className="key key-1" />
              <strong>{hoverDeposit !== null ? pln.format(hoverDeposit) : '—'}</strong>
              <span>suma wpłat</span>
            </div>
            <div className="tip-row">
              <i className="key key-2" />
              <strong>{hoverValue !== null ? pln.format(hoverValue) : '—'}</strong>
              <span>wartość portfela</span>
            </div>
            {hoverValue !== null && hoverDeposit !== null && (
              <div className="tip-row muted">
                <i className="key" />
                <strong>{signed.format(hoverValue - hoverDeposit)}</strong>
                <span>wynik</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
