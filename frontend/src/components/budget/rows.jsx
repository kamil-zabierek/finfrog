import { useState } from 'react'
import { KindSelect } from './inputs.jsx'

const LOCKED_TITLE = 'Pozycja ma kwoty w zatwierdzonych miesiącach'

// Etykieta wiersza: w widoku – nazwa i notatka; w trybie edycji – pola, rodzaj, strzałki, usuwanie
export function RowLabel({ row, editing, index, count, locked, ops, onToggleHidden }) {
  const hideBtn = (
    <button
      className="icon-btn tiny row-hide"
      title={row.hidden ? 'Pokaż pozycję' : 'Ukryj pozycję (nadal liczy się do sum)'}
      aria-label={`${row.hidden ? 'Pokaż' : 'Ukryj'} pozycję ${row.label || 'separator'}`}
      onClick={editing ? () => ops.update(row.id, { hidden: !row.hidden }) : onToggleHidden}
    >
      {row.hidden ? '◉' : '–'}
    </button>
  )
  if (!editing) {
    return (
      <div className="row-head">
        <div>
          <span className="row-label">{row.label}</span>
          {row.note && <span className="row-note">{row.note}</span>}
        </div>
        {row.kind !== 'separator' && hideBtn}
      </div>
    )
  }
  return (
    <div className={'row-edit' + (row.isNew ? ' row-new' : '')}>
      {row.kind !== 'separator' ? (
        <>
          <input
            value={row.label}
            placeholder="nazwa pozycji"
            aria-label="Nazwa pozycji"
            maxLength={100}
            onChange={(e) => ops.update(row.id, { label: e.target.value })}
          />
          <input
            value={row.note ?? ''}
            placeholder="notatka, np. nr konta"
            aria-label="Notatka"
            maxLength={200}
            onChange={(e) => ops.update(row.id, { note: e.target.value })}
          />
        </>
      ) : (
        <span className="muted small">— separator —</span>
      )}
      <span className="row-tools">
        {hideBtn}
        <KindSelect
          value={row.kind}
          aria-label="Rodzaj pozycji"
          disabled={locked}
          title={locked ? LOCKED_TITLE : undefined}
          onChange={(kind) => ops.update(row.id, { kind })}
        />
        <button className="icon-btn tiny" disabled={index === 0} onClick={() => ops.move(index, -1)} aria-label="W górę">
          ↑
        </button>
        <button className="icon-btn tiny" disabled={index === count - 1} onClick={() => ops.move(index, 1)} aria-label="W dół">
          ↓
        </button>
        <button
          className="icon-btn danger tiny"
          aria-label="Usuń pozycję"
          disabled={locked}
          title={locked ? LOCKED_TITLE : 'Usuń pozycję (po zapisaniu)'}
          onClick={() => ops.remove(row.id)}
        >
          ✕
        </button>
      </span>
    </div>
  )
}

export function AddRowForm({ onAdd }) {
  const [label, setLabel] = useState('')
  const [note, setNote] = useState('')
  const [kind, setKind] = useState('expense')
  function submit(e) {
    e.preventDefault()
    onAdd({ label: label.trim(), note: note.trim(), kind })
    setLabel('')
    setNote('')
  }
  return (
    <form className="add-row" onSubmit={submit}>
      <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Nazwa pozycji" required={kind !== 'separator'} maxLength={100} />
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Notatka (opcjonalnie)" maxLength={200} />
      <KindSelect value={kind} onChange={setKind} />
      <button className="btn">Dodaj do listy</button>
    </form>
  )
}
