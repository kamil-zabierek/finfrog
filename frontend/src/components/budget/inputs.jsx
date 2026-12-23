import { useEffect, useState } from 'react'
import { KINDS, money, sameAmount, toInput } from './budgetFormat.js'

// Pole kwoty: sformatowane, a po kliknięciu – edytowalne; zapis przy opuszczeniu pola
export function AmountInput({ value, onSave, placeholder = '', className = '', ariaLabel, readOnly = false }) {
  const [text, setText] = useState(toInput(value))
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    if (!focused) setText(toInput(value))
  }, [value, focused])

  return (
    <input
      className={'amount-input ' + className}
      inputMode="decimal"
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={focused ? text : money(value)}
      readOnly={readOnly}
      tabIndex={readOnly ? -1 : undefined}
      onFocus={(e) => {
        if (readOnly) return
        setFocused(true)
        setText(toInput(value))
        requestAnimationFrame(() => e.target.select())
      }}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (readOnly) return
        setFocused(false)
        if (!sameAmount(text, value)) onSave(text)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          setText(toInput(value))
          requestAnimationFrame(() => e.target.blur())
        }
      }}
    />
  )
}

// Pole tekstowe zapisywane przy opuszczeniu (albo Enter)
export function TextInput({ value, onSave, placeholder, className = '', ariaLabel }) {
  const [text, setText] = useState(value ?? '')
  useEffect(() => setText(value ?? ''), [value])
  return (
    <input
      className={className}
      value={text}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== (value ?? '') && onSave(text)}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  )
}

export function KindSelect({ value, onChange, ...props }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} {...props}>
      {KINDS.map((k) => (
        <option key={k.value} value={k.value}>
          {k.label}
        </option>
      ))}
    </select>
  )
}
