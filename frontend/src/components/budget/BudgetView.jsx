import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api } from '../../api.js'
import { money, monthLabel, sameAmount } from './budgetFormat.js'
import { Cell, Extras } from './cells.jsx'
import MonthHeader from './MonthHeader.jsx'
import { AddRowForm, RowLabel } from './rows.jsx'
import { useRowDraft } from './useRowDraft.js'

const KEEP_MONTHS = 3 // „Ukryj starsze” zostawia tyle najnowszych miesięcy

// Wiersz sum w stopce tabeli; negative – ujemne kwoty na czerwono
function SumRow({ label, months, value, className = '', negative = false }) {
  return (
    <tr className={'sum-row ' + className}>
      <th className="label-col" scope="row">
        {label}
      </th>
      {months.map((m) => (
        <td key={m.id} className={'num' + (negative && Number(value(m)) < 0 ? ' negative' : '')}>
          {money(value(m))}
        </td>
      ))}
      <td className="add-col" />
    </tr>
  )
}

export default function BudgetView({ asset }) {
  const base = `/assets/${asset.id}/budget`
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [showHidden, setShowHidden] = useState(false)
  const [showHiddenRows, setShowHiddenRows] = useState(false)
  const draft = useRowDraft({ data, base, onSaved: setData, setError })
  const { editing, rows } = draft
  const wrapRef = useRef(null)
  const scrolledFor = useRef(null)

  useEffect(() => {
    api(base)
      .then(setData)
      .catch((e) => setError(e.message))
  }, [base])

  // Wywołanie API zmieniającego budżet – odpowiedź to pełny nowy stan
  const call = useCallback(async (method, path, body) => {
    try {
      setData(await api(path, { method, body }))
      setError('')
      return true
    } catch (e) {
      setError(e.message)
      return false
    }
  }, [])

  const months = data?.months ?? []
  const visible = showHidden ? months : months.filter((m) => !m.hidden)
  const hiddenCount = months.filter((m) => m.hidden).length

  // Po wczytaniu / dodaniu miesiąca przewiń do najnowszych kolumn
  const lastVisible = visible.at(-1)?.id
  useLayoutEffect(() => {
    if (wrapRef.current && lastVisible !== scrolledFor.current) {
      wrapRef.current.scrollLeft = wrapRef.current.scrollWidth
      scrolledFor.current = lastVisible
    }
  }, [lastVisible])

  if (!data) return <div className="card muted">{error || 'Ładowanie…'}</div>

  const hiddenRowCount = data.rows.filter((r) => r.hidden).length

  // Pozycje z kwotami w zatwierdzonych miesiącach – nie można ich usunąć ani zmienić rodzaju
  const lockedRowIds = new Set(months.filter((m) => m.confirmed_at).flatMap((m) => Object.keys(m.cells).map(Number)))

  const shownRows = showHiddenRows || editing ? rows : rows.filter((r) => !r.hidden)
  const mainRows = shownRows.filter((r) => r.kind !== 'info')
  const infoRows = shownRows.filter((r) => r.kind === 'info')
  const colSpan = visible.length + 2
  const addMonth = () => call('POST', `${base}/months`, {})

  // Kopiuje kwotę pozycji do następnej (widocznej) kolumny; pyta przed nadpisaniem innej kwoty
  const copyToNext = (row, cell, next) => {
    const target = next.cells[row.id]?.amount
    if (target && !sameAmount(target, cell.amount)) {
      const ok = window.confirm(`${row.label}: nadpisać ${money(target)} w ${monthLabel(next.month)} kwotą ${money(cell.amount)}?`)
      if (!ok) return
    }
    call('PUT', `${base}/months/${next.id}/cells/${row.id}`, { amount: cell.amount })
  }

  const renderRow = (row) => {
    const label = (
      <RowLabel
        row={row}
        editing={editing}
        index={rows.indexOf(row)}
        count={rows.length}
        locked={lockedRowIds.has(row.id)}
        ops={draft.ops}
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
          disabled={months.length <= KEEP_MONTHS}
          onClick={() => call('POST', `${base}/months/hide-older`, { keep: KEEP_MONTHS })}
          title="Schowaj wszystkie miesiące poza trzema najnowszymi"
        >
          Ukryj starsze (zostaw {KEEP_MONTHS} ostatnie)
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
            {draft.dirty && <span className="muted small">Niezapisane zmiany</span>}
            <button className="btn ghost small" onClick={draft.cancel} disabled={draft.saving}>
              Anuluj
            </button>
            <button className="btn small" onClick={draft.save} disabled={draft.saving || !draft.dirty}>
              {draft.saving ? 'Zapisywanie…' : 'Zapisz zmiany'}
            </button>
          </>
        ) : (
          <button className="btn ghost small" onClick={draft.start}>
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
                <button className="add-month" title="Dodaj kolejny miesiąc" aria-label="Dodaj kolejny miesiąc" onClick={addMonth}>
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
            <SumRow label="SUMA WYDATKÓW" months={visible} value={(m) => m.totals.expenses} />
            <SumRow label="POZOSTAŁO" className="remaining" months={visible} value={(m) => m.totals.remaining} negative />
            {infoRows.map(renderRow)}
            {infoRows.length > 0 && (
              <SumRow
                label="POZOSTAŁO PO ODŁOŻENIU"
                className="after-set-aside"
                months={visible}
                value={(m) => m.totals.after_set_aside}
                negative
              />
            )}
          </tfoot>
        </table>
        {months.length === 0 && (
          <div className="empty-state">
            <p>Nie ma jeszcze żadnego miesiąca.</p>
            <button className="btn" onClick={addMonth}>
              + Dodaj bieżący miesiąc
            </button>
          </div>
        )}
      </div>

      {editing && (
        <div className="card">
          <h3>Nowa pozycja</h3>
          <p className="muted small">Pozycja pojawi się na końcu listy – przesuń ją strzałkami. Zostanie zapisana po „Zapisz zmiany”.</p>
          <AddRowForm onAdd={draft.ops.add} />
          <p className="muted small">
            Wpływy zwiększają „Pozostało”, a wydatki i sekcja „Dodatkowe” je zmniejszają. Pozycje odkładane (np. nadpłata kredytu,
            oszczędności) są pokazywane pod „Pozostało”, nie wliczają się do wydatków i pomniejszają „Pozostało po odłożeniu”.
          </p>
        </div>
      )}
    </div>
  )
}
