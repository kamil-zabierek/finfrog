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
