import { useRef, useState } from 'react'

const fmt = (iso) =>
  iso
    ? new Date(iso).toLocaleString('pl-PL', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : '—'

// Ikonka ⓘ z dymkiem metadanych rekordu. Dymek ma position: fixed,
// żeby nie przycinał go przewijany kontener tabeli.
export default function RecordInfo({ record }) {
  const ref = useRef(null)
  const [pos, setPos] = useState(null)

  function show() {
    const r = ref.current.getBoundingClientRect()
    const above = r.top > window.innerHeight / 2
    setPos({ right: window.innerWidth - r.right, top: above ? undefined : r.bottom + 6, bottom: above ? window.innerHeight - r.top + 6 : undefined })
  }
  const hide = () => setPos(null)

  const edited =
    record.updated_at && new Date(record.updated_at) - new Date(record.created_at) > 1000 ? record.updated_at : null

  return (
    <span
      ref={ref}
      className="info-icon"
      tabIndex={0}
      role="button"
      aria-label={`Szczegóły rekordu ${record.id}`}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
        <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.3" />
        <rect x="7.3" y="7" width="1.4" height="4.5" rx="0.7" fill="currentColor" />
        <circle cx="8" cy="4.7" r="0.9" fill="currentColor" />
      </svg>
      {pos && (
        <span className="info-popup" role="tooltip" style={pos}>
          <span className="info-row">
            <span>ID rekordu</span>
            <strong>{record.id}</strong>
          </span>
          <span className="info-row">
            <span>Dodano</span>
            <strong>{fmt(record.created_at)}</strong>
          </span>
          {edited && (
            <span className="info-row">
              <span>Ostatnia zmiana</span>
              <strong>{fmt(edited)}</strong>
            </span>
          )}
          {record.confirmed_at && (
            <span className="info-row">
              <span>Zatwierdzono</span>
              <strong>{fmt(record.confirmed_at)}</strong>
            </span>
          )}
        </span>
      )}
    </span>
  )
}
