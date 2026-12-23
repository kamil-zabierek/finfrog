import { readMass, unitShort } from './units.js'

const formats = {}
const numberFormat = (max, min) =>
  (formats[`${max}:${min}`] ??= new Intl.NumberFormat('pl-PL', { maximumFractionDigits: max, minimumFractionDigits: min }))

export function formatNumber(value, maxDigits = 6, minDigits = 0) {
  if (value === '' || value == null) return ''
  const n = Number(value)
  return Number.isFinite(n) ? numberFormat(maxDigits, minDigits).format(n) : String(value)
}

export function formatDate(value) {
  if (!value) return ''
  const [y, m, d] = String(value).split('-')
  return d ? `${d}.${m}.${y}` : String(value)
}

const MONTH_NAMES = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień']

// "2021-12" -> "grudzień 2021"
export function formatMonth(value) {
  const [y, m] = String(value || '').split('-').map(Number)
  return y && m ? `${MONTH_NAMES[m - 1]} ${y}` : String(value ?? '')
}

// "2021-03" -> "3.2021" (krótko, np. nagłówki kolumn budżetu)
export function formatMonthShort(value) {
  const [y, m] = String(value || '').split('-')
  return m ? `${Number(m)}.${y}` : String(value ?? '')
}

// Data i godzina z ISO (UTC) w strefie lokalnej, np. "05.03.2026, 14:07"
export function formatDateTime(iso, { seconds = false } = {}) {
  if (!iso) return ''
  return new Date(iso).toLocaleString('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}),
  })
}

// Polska odmiana: plural(n, "rekord", "rekordy", "rekordów") – 1 rekord, 3 rekordy, 5 / 12 rekordów, 22 rekordy
export function plural(n, one, few, many) {
  if (n === 1) return one
  const last = n % 10
  const lastTwo = n % 100
  return last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? few : many
}

export function formatValue(field, value) {
  if (field.type === 'month') return value ? formatMonth(value) : ''
  if (field.type === 'number') return formatNumber(value)
  if (field.type === 'mass') {
    if (value == null || value === '') return ''
    const { amount, unit } = readMass(field, value)
    return `${formatNumber(amount)} ${unitShort(unit)}`
  }
  if (field.type === 'date') return formatDate(value)
  return value ?? ''
}

// Dzisiejsza data w strefie lokalnej, w formacie YYYY-MM-DD
export const today = () => new Date().toLocaleDateString('sv-SE')
