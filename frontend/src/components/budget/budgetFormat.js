import { formatMonthShort, formatNumber } from '../../format.js'
import { normalizeNumber } from '../../utils.js'

// Rodzaje pozycji – muszą się zgadzać z RowKind w backend/app/routers/budget.py
export const KINDS = [
  { value: 'income', label: 'Wpływ' },
  { value: 'expense', label: 'Wydatek' },
  { value: 'info', label: 'Odkładana (pod „Pozostało”)' },
  { value: 'separator', label: 'Separator grupy' },
]

// Kwota do wyświetlenia: zawsze 2 miejsca po przecinku; pusta -> ''
export const money = (v) => (v === null || v === undefined || v === '' ? '' : formatNumber(v, 2, 2))

// Kwota do edycji w polu: z przecinkiem, bez formatowania tysięcy
export const toInput = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','))

// Czy dwie kwoty (wpisana i zapisana) to ta sama liczba
export const sameAmount = (a, b) => normalizeNumber(a) === normalizeNumber(b)

export const monthLabel = formatMonthShort
