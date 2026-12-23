import { normalizeNumber } from './utils.js'

// Jednostki masy – muszą się zgadzać z backend/app/units.py
export const GRAMS_PER_OZ = 31.1034768 // uncja trojańska

export const MASS_UNITS = [
  { value: 'g', short: 'g', label: 'gram (g)', grams: 1 },
  { value: 'kg', short: 'kg', label: 'kilogram (kg)', grams: 1000 },
  { value: 'oz', short: 'oz', label: 'uncja trojańska (oz)', grams: GRAMS_PER_OZ },
]

const byValue = Object.fromEntries(MASS_UNITS.map((u) => [u.value, u]))

export const unitShort = (unit) => byValue[unit]?.short ?? unit ?? ''

// Podgląd przeliczenia w formularzu (właściwe wyliczenie robi backend)
export function convertMass(amount, from, to) {
  const n = Number(normalizeNumber(amount))
  if (!Number.isFinite(n) || !byValue[from] || !byValue[to]) return null
  return (n * byValue[from].grams) / byValue[to].grams
}

// Zapisana wartość pola masy -> { amount, unit }; toleruje stare wpisy liczbowe
export function readMass(field, raw) {
  if (raw && typeof raw === 'object') return { amount: raw.amount ?? '', unit: raw.unit || field.unit || 'g' }
  return { amount: raw ?? '', unit: field.unit || 'g' }
}
