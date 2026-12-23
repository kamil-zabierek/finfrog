import { AmountInput, TextInput } from './inputs.jsx'
import { money } from './budgetFormat.js'

// Kwota pozycji w miesiącu + znacznik „zapłacone” + kopiowanie do następnego miesiąca
export function Cell({ cell, onSave, ariaLabel, locked, onCopyNext, copyTitle }) {
  const paid = !!cell?.paid
  return (
    <div className={'budget-cell' + (paid ? ' paid' : '') + (locked ? ' locked' : '')}>
      <AmountInput value={cell?.amount} onSave={(amount) => onSave({ amount })} ariaLabel={ariaLabel} readOnly={locked} />
      <button
        className="paid-btn"
        aria-pressed={paid}
        disabled={locked}
        title={paid ? 'Zapłacone – kliknij, aby cofnąć' : 'Oznacz jako zapłacone'}
        aria-label={paid ? `${ariaLabel}: zapłacone` : `${ariaLabel}: oznacz jako zapłacone`}
        onClick={() => onSave({ paid: !paid })}
      >
        ✓
      </button>
      {onCopyNext ? (
        <button className="copy-next" title={copyTitle} aria-label={copyTitle} onClick={onCopyNext}>
          →
        </button>
      ) : (
        <span className="copy-next-placeholder" />
      )}
    </div>
  )
}

// Sekcja „Dodatkowe” jednego miesiąca: opis + kwota; w zatwierdzonym miesiącu tylko do odczytu
export function Extras({ month, call, base }) {
  if (month.confirmed_at) {
    return (
      <div className="extras">
        {month.extras.map((e) => (
          <div className="extra readonly" key={e.id}>
            <span className="extra-label">{e.label}</span>
            <span className="extra-amount num">{money(e.amount)}</span>
          </div>
        ))}
      </div>
    )
  }
  return (
    <div className="extras">
      {month.extras.map((e) => (
        <div className="extra" key={e.id}>
          <TextInput
            className="extra-label"
            value={e.label}
            placeholder="co"
            ariaLabel="Opis wydatku"
            onSave={(label) => call('PUT', `${base}/extras/${e.id}`, { label, amount: e.amount })}
          />
          <AmountInput
            className="extra-amount"
            value={e.amount}
            placeholder="ile"
            ariaLabel="Kwota wydatku"
            onSave={(amount) => call('PUT', `${base}/extras/${e.id}`, { label: e.label, amount })}
          />
          <button
            className="icon-btn danger tiny"
            title="Usuń"
            aria-label="Usuń wydatek"
            onClick={() => call('DELETE', `${base}/extras/${e.id}`)}
          >
            ✕
          </button>
        </div>
      ))}
      <button className="link add-extra" onClick={() => call('POST', `${base}/months/${month.id}/extras`, { label: '' })}>
        + dodaj
      </button>
    </div>
  )
}
