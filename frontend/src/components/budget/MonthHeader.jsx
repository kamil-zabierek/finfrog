import { formatDateTime } from '../../format.js'
import { monthLabel } from './budgetFormat.js'

// Nagłówek kolumny miesiąca: nazwa, zatwierdzenie (kłódka), ukrywanie, usuwanie
export default function MonthHeader({ month, call, base }) {
  const label = monthLabel(month.month)
  const hideBtn = (
    <button
      className="icon-btn tiny"
      title={month.hidden ? 'Pokaż miesiąc' : 'Ukryj miesiąc'}
      aria-label={`${month.hidden ? 'Pokaż' : 'Ukryj'} ${label}`}
      onClick={() => call('PATCH', `${base}/months/${month.id}`, { hidden: !month.hidden })}
    >
      {month.hidden ? '◉' : '–'}
    </button>
  )
  if (month.confirmed_at) {
    return (
      <div className="month-head">
        <span className="month-name">
          {label}{' '}
          <span
            className="lock-badge"
            title={`Zatwierdzony ${formatDateTime(month.confirmed_at, { seconds: true })} – odblokowanie: make unlock-month`}
            aria-label="Miesiąc zatwierdzony"
          >
            🔒
          </span>
        </span>
        <span className="month-tools">{hideBtn}</span>
      </div>
    )
  }
  return (
    <div className="month-head">
      <span className="month-name">{label}</span>
      <span className="month-tools">
        <button
          className="icon-btn tiny confirm-month"
          title="Zatwierdź miesiąc – zablokuj edycję"
          aria-label={`Zatwierdź ${label}`}
          onClick={() =>
            window.confirm(
              `Zatwierdzić miesiąc ${label}? Po zatwierdzeniu nie będzie można zmieniać jego kwot ani go usunąć.`,
            ) && call('POST', `${base}/months/${month.id}/confirm`)
          }
        >
          🔒
        </button>
        {hideBtn}
        <button
          className="icon-btn danger tiny"
          title="Usuń miesiąc"
          aria-label={`Usuń ${label}`}
          onClick={() => window.confirm(`Usunąć miesiąc ${label} ze wszystkimi kwotami?`) && call('DELETE', `${base}/months/${month.id}`)}
        >
          ✕
        </button>
      </span>
    </div>
  )
}
