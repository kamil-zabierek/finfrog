import { useMemo, useRef, useState } from 'react'
import { formatMonth } from '../format.js'
import { ChartTip, DAY, MARGIN as M, TipRow, YAxis, crosshairHandlers, niceStep, pln, ticks, useWidth } from './chartKit.jsx'

const HEIGHT = 300

// Kolory serii – sloty 1–5 palety kategorycznej, w stałej kolejności (CSS: --series-1 … --series-5)
const SERIES_VARS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)', 'var(--series-5)']

const monthTime = (ym) => {
  const [y, m] = String(ym).split('-').map(Number)
  return Date.UTC(y, (m || 1) - 1, 1)
}

/**
 * Wykres liniowy wszystkich kolumn liczbowych (i wyliczanych) rekordów w czasie.
 * fields – pola zakładki; records – rekordy; reference – { value, label } (linia odniesienia, opcjonalnie)
 */
export default function IncomeChart({ fields, records, reference }) {
  const wrapRef = useRef(null)
  const width = useWidth(wrapRef)
  const [hoverT, setHoverT] = useState(null)

  const { timeField, seriesFields } = useMemo(
    () => ({
      timeField: fields.find((f) => f.type === 'month' || f.type === 'date'),
      seriesFields: fields.filter((f) => ['number', 'total', 'difference'].includes(f.type)).slice(0, SERIES_VARS.length),
    }),
    [fields],
  )

  const points = useMemo(() => {
    if (!timeField || !records) return []
    return records
      .map((r) => {
        const raw = r.values[timeField.key]
        if (!raw) return null
        const t = timeField.type === 'month' ? monthTime(raw) : Date.parse(`${raw}T00:00:00Z`)
        const vals = {}
        for (const f of seriesFields) {
          const v = Number(f.type === 'number' ? r.values[f.key] : r.computed?.[f.key])
          if (Number.isFinite(v)) vals[f.key] = v
        }
        return { t, label: timeField.type === 'month' ? formatMonth(raw) : raw, vals }
      })
      .filter(Boolean)
      .sort((a, b) => a.t - b.t)
  }, [records, timeField, seriesFields])

  if (!timeField || seriesFields.length === 0) return null

  let t0 = points[0]?.t
  let t1 = points.at(-1)?.t
  if (t0 === t1 && t0 !== undefined) {
    t0 -= 31 * DAY
    t1 += 31 * DAY
  }
  const allValues = points.flatMap((p) => Object.values(p.vals))
  if (reference?.value) allValues.push(reference.value)
  const maxV = Math.max(0, ...allValues)
  const yStep = niceStep(maxV || 1, 5)
  const yMax = Math.ceil((maxV * 1.05 || 1) / yStep) * yStep
  const plotW = Math.max(0, width - M.left - M.right)
  const plotH = HEIGHT - M.top - M.bottom
  const x = (t) => M.left + ((t - t0) / (t1 - t0 || 1)) * plotW
  const y = (v) => M.top + plotH - (v / yMax) * plotH
  const yTicks = ticks(0, yMax, yStep)

  // Ticki X: początki lat (albo miesięcy przy krótkim zakresie)
  const xTicks = []
  if (points.length) {
    const startYear = new Date(t0).getUTCFullYear()
    const endYear = new Date(t1).getUTCFullYear()
    if (endYear - startYear >= 2) {
      for (let yy = startYear + 1; yy <= endYear; yy++) xTicks.push({ t: Date.UTC(yy, 0, 1), label: String(yy) })
    } else {
      const d = new Date(t0)
      for (let cur = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); cur <= t1; ) {
        const c = new Date(cur)
        xTicks.push({ t: cur, label: formatMonth(`${c.getUTCFullYear()}-${c.getUTCMonth() + 1}`) })
        cur = Date.UTC(c.getUTCFullYear(), c.getUTCMonth() + 1, 1)
      }
    }
  }
  const maxLabels = Math.max(2, Math.floor(plotW / 80))
  const every = Math.ceil(xTicks.length / maxLabels) || 1
  const shownTicks = xTicks.filter((_, i) => i % every === 0)

  const crosshair = crosshairHandlers({ times: points.map((p) => p.t), x, hoverT, setHoverT })
  const hover = points.find((p) => p.t === hoverT)

  return (
    <div className="card chart-card">
      <div className="widget-head">
        <h3>Historia dochodów</h3>
      </div>
      <div className="chart-legend income-legend" aria-hidden="true">
        {seriesFields.map((f, i) => (
          <span key={f.key}>
            <i className="key" style={{ background: SERIES_VARS[i] }} /> {f.label}
          </span>
        ))}
        {reference?.value ? (
          <span>
            <i className="key key-ref" /> {reference.label}
          </span>
        ) : null}
      </div>
      <div className="chart-wrap" ref={wrapRef}>
        {!records ? (
          <div className="chart-empty muted">Ładowanie…</div>
        ) : points.length === 0 ? (
          <div className="chart-empty muted">Dodaj pierwszy miesiąc dochodów, żeby zobaczyć wykres.</div>
        ) : (
          width > 0 && (
            <svg
              width={width}
              height={HEIGHT}
              className="chart"
              role="img"
              aria-label={`Wykres: ${seriesFields.map((f) => f.label).join(', ')} w czasie. Dokładne wartości są w tabeli poniżej.`}
              tabIndex={0}
              {...crosshair}
            >
              <YAxis values={yTicks} y={y} plotW={plotW} />
              {shownTicks.map((tk) => (
                <text key={tk.t} className="axis" x={x(tk.t)} y={HEIGHT - 8} textAnchor="middle">
                  {tk.label}
                </text>
              ))}
              {reference?.value ? (
                <line className="ref-line" x1={M.left} x2={M.left + plotW} y1={y(reference.value)} y2={y(reference.value)} />
              ) : null}
              {seriesFields.map((f, i) => {
                const pts = points.filter((p) => p.vals[f.key] !== undefined)
                const d = pts.map((p, j) => `${j ? 'L' : 'M'}${x(p.t)},${y(p.vals[f.key])}`).join('')
                return (
                  <g key={f.key}>
                    <path className="line" d={d} style={{ stroke: SERIES_VARS[i] }} />
                    {pts.map((p) => (
                      <circle key={p.t} className="dot" cx={x(p.t)} cy={y(p.vals[f.key])} r={4} style={{ fill: SERIES_VARS[i] }} />
                    ))}
                  </g>
                )
              })}
              {hover && (
                <g className="crosshair">
                  <line x1={x(hover.t)} x2={x(hover.t)} y1={M.top} y2={M.top + plotH} />
                  {seriesFields.map((f, i) =>
                    hover.vals[f.key] !== undefined ? (
                      <circle key={f.key} className="dot" cx={x(hover.t)} cy={y(hover.vals[f.key])} r={5.5} style={{ fill: SERIES_VARS[i] }} />
                    ) : null,
                  )}
                </g>
              )}
            </svg>
          )
        )}
        {hover && (
          <ChartTip left={x(hover.t)} width={width} plotW={plotW} title={hover.label}>
            {seriesFields.map((f, i) => (
              <TipRow
                key={f.key}
                keyColor={SERIES_VARS[i]}
                value={hover.vals[f.key] !== undefined ? pln.format(hover.vals[f.key]) : '—'}
                label={f.label}
              />
            ))}
          </ChartTip>
        )}
      </div>
    </div>
  )
}
