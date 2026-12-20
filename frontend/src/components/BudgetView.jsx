import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api } from '../api.js'
import { formatNumber } from '../format.js'

const KINDS = [
  { value: 'income', label: 'Wpływ' },
  { value: 'expense', label: 'Wydatek' },
  { value: 'info', label: 'Odkładana (pod „Pozostało”)' },
  { value: 'separator', label: 'Separator grupy' },
]

const money = (v) => (v === null || v === undefined || v === '' ? '' : formatNumber(v, 2, 2))
const toInput = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','))
const norm = (v) => String(v ?? '').replace(/\s/g, '').replace(',', '.')
const monthLabel = (ym) => {
  const [y, m] = ym.split('-')
  return `${Number(m)}.${y}`
}

// Pole kwoty: sformatowane, a po kliknięciu – edytowalne; zapis przy opuszczeniu pola
function AmountInput({ value, onSave, placeholder = '', className = '', ariaLabel, readOnly = false }) {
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
        if (norm(text) !== norm(value)) onSave(text)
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

function TextInput({ value, onSave, placeholder, className = '', ariaLabel }) {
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

function Cell({ cell, onSave, ariaLabel, locked, onCopyNext, copyTitle }) {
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

function Extras({ month, call, base }) {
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

function MonthHeader({ month, call, base }) {
  const locked = !!month.confirmed_at
  const hideBtn = (
    <button
      className="icon-btn tiny"
      title={month.hidden ? 'Pokaż miesiąc' : 'Ukryj miesiąc'}
      aria-label={`${month.hidden ? 'Pokaż' : 'Ukryj'} ${monthLabel(month.month)}`}
      onClick={() => call('PATCH', `${base}/months/${month.id}`, { hidden: !month.hidden })}
    >
      {month.hidden ? '◉' : '–'}
    </button>
  )
  if (locked) {
    return (
      <div className="month-head">
        <span className="month-name">
          {monthLabel(month.month)}{' '}
          <span
            className="lock-badge"
            title={`Zatwierdzony ${new Date(month.confirmed_at).toLocaleString('pl-PL')} – odblokowanie: make unlock-month`}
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
      <span className="month-name">{monthLabel(month.month)}</span>
      <span className="month-tools">
        <button
          className="icon-btn tiny confirm-month"
          title="Zatwierdź miesiąc – zablokuj edycję"
          aria-label={`Zatwierdź ${monthLabel(month.month)}`}
          onClick={() =>
            window.confirm(
              `Zatwierdzić miesiąc ${monthLabel(month.month)}? Po zatwierdzeniu nie będzie można zmieniać jego kwot ani go usunąć.`,
            ) && call('POST', `${base}/months/${month.id}/confirm`)
          }
        >
          🔒
        </button>
        {hideBtn}
        <button
          className="icon-btn danger tiny"
          title="Usuń miesiąc"
          aria-label={`Usuń ${monthLabel(month.month)}`}
          onClick={() =>
            window.confirm(`Usunąć miesiąc ${monthLabel(month.month)} ze wszystkimi kwotami?`) &&
            call('DELETE', `${base}/months/${month.id}`)
          }
        >
          ✕
        </button>
      </span>
    </div>
  )
}

function RowLabel({ row, editing, index, count, locked, ops, onToggleHidden }) {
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
  const lockedTitle = 'Pozycja ma kwoty w zatwierdzonych miesiącach'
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
        <select
          value={row.kind}
          aria-label="Rodzaj pozycji"
          disabled={locked}
          title={locked ? lockedTitle : undefined}
          onChange={(e) => ops.update(row.id, { kind: e.target.value })}
        >
          {KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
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
          title={locked ? lockedTitle : 'Usuń pozycję (po zapisaniu)'}
          onClick={() => ops.remove(row.id)}
        >
          ✕
        </button>
      </span>
    </div>
  )
}

function AddRowForm({ onAdd }) {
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
      <select value={kind} onChange={(e) => setKind(e.target.value)}>
        {KINDS.map((k) => (
          <option key={k.value} value={k.value}>
            {k.label}
          </option>
        ))}
      </select>
      <button className="btn">Dodaj do listy</button>
    </form>
  )
}

const ROW_FIELDS = ['label', 'note', 'kind', 'hidden']
const rowKey = (r) => JSON.stringify([r.id, r.label, r.note || '', r.kind, !!r.hidden])

export default function BudgetView({ asset }) {
  const base = `/assets/${asset.id}/budget`
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [showHidden, setShowHidden] = useState(false)
  const [showHiddenRows, setShowHiddenRows] = useState(false)
  // Szkic edycji pozycji: zmiany trafiają do bazy dopiero po „Zapisz zmiany”
  const [draft, setDraft] = useState(null) // null | { rows, deleted, nextId }
  const [saving, setSaving] = useState(false)
  const editing = draft !== null
  const wrapRef = useRef(null)
  const scrolledFor = useRef(null)

  useEffect(() => {
    api(base)
      .then(setData)
      .catch((e) => setError(e.message))
  }, [base])

  // Wywołanie API zmieniającego budżet – odpowiedź to pełny nowy stan
  const call = useCallback(
    async (method, path, body) => {
      try {
        const next = await api(path, { method, body })
        setData(next)
        setError('')
        return true
      } catch (e) {
        setError(e.message)
        return false
      }
    },
    [],
  )

  const months = data?.months ?? []
  const visible = showHidden ? months : months.filter((m) => !m.hidden)
  const hiddenCount = months.length - months.filter((m) => !m.hidden).length

  // Po wczytaniu / dodaniu miesiąca przewiń do najnowszych kolumn
  const lastVisible = visible.at(-1)?.id
  useLayoutEffect(() => {
    if (wrapRef.current && lastVisible !== scrolledFor.current) {
      wrapRef.current.scrollLeft = wrapRef.current.scrollWidth
      scrolledFor.current = lastVisible
    }
  }, [lastVisible])

  if (!data) return <div className="card muted">{error || 'Ładowanie…'}</div>

  const rows = editing ? draft.rows : data.rows
  const hiddenRowCount = data.rows.filter((r) => r.hidden).length

  // Pozycje z kwotami w zatwierdzonych miesiącach – nie można ich usunąć ani zmienić rodzaju
  const lockedRowIds = new Set(
    months.filter((m) => m.confirmed_at).flatMap((m) => Object.keys(m.cells).map(Number)),
  )

  const dirty =
    editing && (draft.deleted.length > 0 || draft.rows.map(rowKey).join('|') !== data.rows.map(rowKey).join('|'))

  const ops = {
    update: (id, patch) => setDraft((d) => ({ ...d, rows: d.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) })),
    move: (index, delta) =>
      setDraft((d) => {
        const list = [...d.rows]
        ;[list[index], list[index + delta]] = [list[index + delta], list[index]]
        return { ...d, rows: list }
      }),
    remove: (id) =>
      setDraft((d) => ({
        ...d,
        rows: d.rows.filter((r) => r.id !== id),
        deleted: typeof id === 'number' ? [...d.deleted, id] : d.deleted,
      })),
    add: ({ label, note, kind }) =>
      setDraft((d) => ({
        ...d,
        nextId: d.nextId + 1,
        rows: [...d.rows, { id: `new-${d.nextId}`, label, note: note || null, kind, hidden: false, isNew: true }],
      })),
  }

  const startEditing = () => {
    setError('')
    setDraft({ rows: data.rows.map((r) => ({ ...r })), deleted: [], nextId: 1 })
  }

  const cancelEditing = () => {
    if (dirty && !window.confirm('Odrzucić niezapisane zmiany pozycji?')) return
    setDraft(null)
  }

  async function saveEditing() {
    const empty = draft.rows.find((r) => r.kind !== 'separator' && !r.label.trim())
    if (empty) return setError('Każda pozycja (poza separatorem) musi mieć nazwę')
    if (draft.deleted.length) {
      const names = draft.deleted.map((id) => data.rows.find((r) => r.id === id)?.label || 'separator').join(', ')
      if (!window.confirm(`Usunąć pozycje: ${names} – razem z ich kwotami we wszystkich miesiącach?`)) return
    }
    setSaving(true)
    setError('')
    try {
      for (const id of draft.deleted) await api(`${base}/rows/${id}`, { method: 'DELETE' })
      const original = new Map(data.rows.map((r) => [r.id, r]))
      // Usunięte numery mogą zostać nadane nowym pozycjom (SQLite), więc ich nie liczymy jako znanych
      const known = new Set(data.rows.filter((r) => !draft.deleted.includes(r.id)).map((r) => r.id))
      const idMap = {}
      for (const r of draft.rows) {
        if (r.isNew) {
          const state = await api(`${base}/rows`, { method: 'POST', body: { label: r.label, note: r.note, kind: r.kind } })
          const created = state.rows.find((x) => !known.has(x.id))
          known.add(created.id)
          idMap[r.id] = created.id
          if (r.hidden) await api(`${base}/rows/${created.id}`, { method: 'PATCH', body: { hidden: true } })
          continue
        }
        const o = original.get(r.id)
        const patch = {}
        for (const f of ROW_FIELDS) {
          const a = f === 'note' ? r.note || '' : r[f]
          const b = f === 'note' ? o.note || '' : o[f]
          if (a !== b) patch[f] = f === 'label' ? r.label.trim() : a
        }
        if (Object.keys(patch).length) await api(`${base}/rows/${r.id}`, { method: 'PATCH', body: patch })
      }
      const ids = draft.rows.map((r) => idMap[r.id] ?? r.id)
      setData(await api(`${base}/rows/order`, { method: 'PUT', body: { ids } }))
      setDraft(null)
    } catch (e) {
      setError(`${e.message} – część zmian mogła zostać zapisana, sprawdź listę pozycji`)
      setData(await api(base).catch(() => data))
      setDraft(null)
    } finally {
      setSaving(false)
    }
  }
  const shownRows = showHiddenRows || editing ? rows : rows.filter((r) => !r.hidden)
  const mainRows = shownRows.filter((r) => r.kind !== 'info')
  const infoRows = shownRows.filter((r) => r.kind === 'info')
  const colSpan = visible.length + 2

  // Kopiuje kwotę pozycji do następnej (widocznej) kolumny; pyta przed nadpisaniem innej kwoty
  const copyToNext = (row, cell, next) => {
    const target = next.cells[row.id]?.amount
    if (target && norm(target) !== norm(cell.amount)) {
      const ok = window.confirm(
        `${row.label}: nadpisać ${money(target)} w ${monthLabel(next.month)} kwotą ${money(cell.amount)}?`,
      )
      if (!ok) return
    }
    call('PUT', `${base}/months/${next.id}/cells/${row.id}`, { amount: cell.amount })
  }

  const renderRow = (row) => {
    const index = rows.indexOf(row)
    const label = (
      <RowLabel
        row={row}
        editing={editing}
        index={index}
        count={rows.length}
        locked={lockedRowIds.has(row.id)}
        ops={ops}
        onToggleHidden={() => call('PATCH', `${base}/rows/${row.id}`, { hidden: !row.hidden })}
      />
    )
    if (row.kind === 'separator') {
      return (
        <tr key={row.id} className={'sep-row' + (row.hidden ? ' hidden-row' : '')}>
          <th className="label-col">{editing && label}</th>
          <td colSpan={colSpan - 1} />
        </tr>
      )
    }
    return (
      <tr key={row.id} className={`kind-${row.kind}` + (row.hidden ? ' hidden-row' : '')}>
        <th className="label-col" scope="row">
          {label}
        </th>
        {visible.map((m, i) => {
          const cell = m.cells[row.id]
          const next = visible[i + 1]
          const canCopy = !editing && next && !next.confirmed_at && cell?.amount
          return (
            <td key={m.id} className={(m.hidden ? 'hidden-month' : '') + (m.confirmed_at ? ' locked-month' : '')}>
              <Cell
                cell={cell}
                locked={!!m.confirmed_at || editing}
                ariaLabel={`${row.label} ${monthLabel(m.month)}`}
                onSave={(body) => call('PUT', `${base}/months/${m.id}/cells/${row.id}`, body)}
                copyTitle={canCopy ? `Kopiuj ${money(cell.amount)} do ${monthLabel(next.month)}` : undefined}
                onCopyNext={canCopy ? () => copyToNext(row, cell, next) : undefined}
              />
            </td>
          )
        })}
        <td className="add-col" />
      </tr>
    )
  }

  return (
    <div className="budget">
      <div className="budget-toolbar">
        <button className="btn ghost small" onClick={() => setShowHidden((v) => !v)} disabled={hiddenCount === 0 && !showHidden}>
          {showHidden ? 'Ukryj schowane miesiące' : `Pokaż ukryte miesiące (${hiddenCount})`}
        </button>
        <button
          className="btn ghost small"
          disabled={months.length <= 3}
          onClick={() => call('POST', `${base}/months/hide-older`, { keep: 3 })}
          title="Schowaj wszystkie miesiące poza trzema najnowszymi"
        >
          Ukryj starsze (zostaw 3 ostatnie)
        </button>
        <button
          className="btn ghost small"
          onClick={() => setShowHiddenRows((v) => !v)}
          disabled={hiddenRowCount === 0 && !showHiddenRows}
          title="Ukryte pozycje nadal liczą się do sum"
        >
          {showHiddenRows ? 'Schowaj ukryte pozycje' : `Pokaż ukryte pozycje (${hiddenRowCount})`}
        </button>
        <div className="spacer" />
        {editing ? (
          <>
            {dirty && <span className="muted small">Niezapisane zmiany</span>}
            <button className="btn ghost small" onClick={cancelEditing} disabled={saving}>
              Anuluj
            </button>
            <button className="btn small" onClick={saveEditing} disabled={saving || !dirty}>
              {saving ? 'Zapisywanie…' : 'Zapisz zmiany'}
            </button>
          </>
        ) : (
          <button className="btn ghost small" onClick={startEditing}>
            ✎ Edytuj pozycje
          </button>
        )}
      </div>

      {error && <div className="alert">{error}</div>}

      <div className="card budget-wrap" ref={wrapRef}>
        <table className="budget-table">
          <thead>
            <tr>
              <th className="label-col corner" />
              {visible.map((m) => (
                <th key={m.id} className={'month-col' + (m.hidden ? ' hidden-month' : '')}>
                  <MonthHeader month={m} call={call} base={base} />
                </th>
              ))}
              <th className="add-col">
                <button className="add-month" title="Dodaj kolejny miesiąc" aria-label="Dodaj kolejny miesiąc" onClick={() => call('POST', `${base}/months`, {})}>
                  +
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {mainRows.map(renderRow)}
            <tr className="extras-row">
              <th className="label-col" scope="row">
                <span className="row-label">DODATKOWE</span>
              </th>
              {visible.map((m) => (
                <td key={m.id} className={m.hidden ? 'hidden-month' : ''}>
                  <Extras month={m} call={call} base={base} />
                </td>
              ))}
              <td className="add-col" />
            </tr>
          </tbody>
          <tfoot>
            <tr className="sum-row">
              <th className="label-col" scope="row">SUMA WYDATKÓW</th>
              {visible.map((m) => (
                <td key={m.id} className="num">
                  {money(m.totals.expenses)}
                </td>
              ))}
              <td className="add-col" />
            </tr>
            <tr className="sum-row remaining">
              <th className="label-col" scope="row">POZOSTAŁO</th>
              {visible.map((m) => (
                <td key={m.id} className={'num' + (Number(m.totals.remaining) < 0 ? ' negative' : '')}>
                  {money(m.totals.remaining)}
                </td>
              ))}
              <td className="add-col" />
            </tr>
            {infoRows.map(renderRow)}
            {infoRows.length > 0 && (
              <tr className="sum-row after-set-aside">
                <th className="label-col" scope="row">POZOSTAŁO PO ODŁOŻENIU</th>
                {visible.map((m) => (
                  <td key={m.id} className={'num' + (Number(m.totals.after_set_aside) < 0 ? ' negative' : '')}>
                    {money(m.totals.after_set_aside)}
                  </td>
                ))}
                <td className="add-col" />
              </tr>
            )}
          </tfoot>
        </table>
        {months.length === 0 && (
          <div className="empty-state">
            <p>Nie ma jeszcze żadnego miesiąca.</p>
            <button className="btn" onClick={() => call('POST', `${base}/months`, {})}>
              + Dodaj bieżący miesiąc
            </button>
          </div>
        )}
      </div>

      {editing && (
        <div className="card">
          <h3>Nowa pozycja</h3>
          <p className="muted small">Pozycja pojawi się na końcu listy – przesuń ją strzałkami. Zostanie zapisana po „Zapisz zmiany”.</p>
          <AddRowForm onAdd={ops.add} />
          <p className="muted small">
            Wpływy zwiększają „Pozostało”, a wydatki i sekcja „Dodatkowe” je zmniejszają. Pozycje odkładane (np. nadpłata kredytu,
            oszczędności) są pokazywane pod „Pozostało”, nie wliczają się do wydatków i pomniejszają „Pozostało po odłożeniu”.
          </p>
        </div>
      )}
    </div>
  )
}
