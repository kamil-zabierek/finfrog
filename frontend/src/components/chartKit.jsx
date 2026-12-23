// Wspólne elementy wykresów SVG (PortfolioChart, IncomeChart): skala, szerokość, oś Y, crosshair, dymek.
import { useEffect, useState } from 'react'

export const DAY = 86400000
export const MARGIN = { top: 16, right: 20, bottom: 30, left: 64 }

export const pln = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN', maximumFractionDigits: 2 })
const plnAxis = new Intl.NumberFormat('pl-PL', { notation: 'compact', maximumFractionDigits: 1 })

// „Ładny” krok osi (1, 2, 2,5, 5 × 10^n), żeby na zakres przypadło ok. `target` podziałek
export function niceStep(range, target) {
  const raw = range / target
  const mag = 10 ** Math.floor(Math.log10(raw))
  const n = raw / mag
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag
}

export function ticks(min, max, step) {
  const out = []
  for (let v = min; v <= max + 1e-9; v += step) out.push(v)
  return out
}

// Szerokość elementu (ResizeObserver) – wykres rysujemy dopiero, gdy jest > 0
export function useWidth(ref) {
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

/**
 * Obsługa crosshaira na <svg>: przyciąganie do najbliższej daty z `times` (posortowane),
 * strzałki ← / → przy fokusie, schowanie po opuszczeniu. x – skala czasu na piksele.
 */
export function crosshairHandlers({ times, x, hoverT, setHoverT }) {
  const clear = () => setHoverT(null)
  return {
    onMouseMove(e) {
      const px = e.clientX - e.currentTarget.getBoundingClientRect().left
      let best = null
      for (const t of times) if (best === null || Math.abs(x(t) - px) < Math.abs(x(best) - px)) best = t
      setHoverT(best)
    },
    onKeyDown(e) {
      if (!times.length) return
      const i = hoverT === null ? -1 : times.indexOf(hoverT)
      if (e.key === 'ArrowRight') setHoverT(times[Math.min(times.length - 1, i + 1)])
      else if (e.key === 'ArrowLeft') setHoverT(times[Math.max(0, i - 1)])
      else return
      e.preventDefault()
    },
    onMouseLeave: clear,
    onBlur: clear,
  }
}

// Linie siatki i opisy osi Y (kwoty w zł)
export function YAxis({ values, y, plotW }) {
  return values.map((v) => (
    <g key={v}>
      <line className="grid" x1={MARGIN.left} x2={MARGIN.left + plotW} y1={y(v)} y2={y(v)} />
      <text className="axis" x={MARGIN.left - 8} y={y(v)} dy="0.32em" textAnchor="end">
        {plnAxis.format(v)} zł
      </text>
    </g>
  ))
}

// Dymek przy crosshairze – po prawej od linii, a w prawej połowie wykresu po lewej
export function ChartTip({ left, width, plotW, title, children }) {
  const flip = left > MARGIN.left + plotW / 2
  return (
    <div className="chart-tip" style={flip ? { right: width - left + 12 } : { left: left + 12 }} role="status">
      <div className="tip-date">{title}</div>
      {children}
    </div>
  )
}

export function TipRow({ keyClass = '', keyColor, value, label, muted = false }) {
  return (
    <div className={'tip-row' + (muted ? ' muted' : '')}>
      <i className={'key ' + keyClass} style={keyColor ? { background: keyColor } : undefined} />
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  )
}
