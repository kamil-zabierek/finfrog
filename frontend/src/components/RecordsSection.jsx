import { useCallback, useEffect, useState } from 'react'
import { api } from '../api.js'
import { formatNumber, formatValue } from '../format.js'
import { unitShort } from '../units.js'
import RecordForm from './RecordForm.jsx'
import RecordInfo from './RecordInfo.jsx'
import Pagination, { PAGE_SIZES } from './Pagination.jsx'

// Formularz + tabela rekordów jednego rodzaju (kind: "entry" – rekordy zakładki, "snapshot" – wyceny).
export default function RecordsSection({ assetId, kind = 'entry', fields, title, formTitle, emptyText, onData }) {
  const [data, setData] = useState({ records: [], totals: {} })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editId, setEditId] = useState(null)
  const [page, setPage] = useState(1)
  // Rozmiar strony zapamiętywany osobno dla rekordów i wycen
  const sizeKey = `finfrog_page_size_${kind}`
  const [pageSize, setPageSize] = useState(() => {
    const saved = Number(localStorage.getItem(sizeKey))
    return PAGE_SIZES.includes(saved) ? saved : 5
  })

  function changePageSize(n) {
    setPageSize(n)
    setPage(1)
    localStorage.setItem(sizeKey, String(n))
  }

  const base = `/assets/${assetId}/records`
  const query = kind === 'entry' ? '' : `?kind=${kind}`

  const load = useCallback(async () => {
    try {
      const d = await api(`${base}${query}`)
      setData(d)
      onData?.(d)
      setError('')
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [base, query, onData])

  useEffect(() => {
    load()
  }, [load])

  async function create(values) {
    await api(`${base}${query}`, { method: 'POST', body: { values } })
    await load()
  }

  async function update(id, values) {
    await api(`${base}/${id}`, { method: 'PUT', body: { values } })
    setEditId(null)
    await load()
  }

  async function run(fn) {
    try {
      await fn()
      await load()
    } catch (e) {
      setError(e.message)
    }
  }

  const confirmRecord = (id) =>
    window.confirm('Zatwierdzić rekord? Po zatwierdzeniu nie będzie można go edytować ani usunąć.') &&
    run(() => api(`${base}/${id}/confirm`, { method: 'POST' }))

  const remove = (id) => window.confirm('Usunąć ten rekord?') && run(() => api(`${base}/${id}`, { method: 'DELETE' }))

  // Kolumny tabeli: każde pole + kolumna wyliczana po polu masy (np. „Ilość [g]”)
  const columns = fields.flatMap((f) => {
    if (f.type === 'total' || f.type === 'difference') return [{ id: f.key, field: f, numeric: true, computed: true, label: f.label }]
    const col = { id: f.key, field: f, numeric: f.type === 'number' || f.type === 'mass', label: f.label }
    if (f.type !== 'mass') return [col]
    const target = f.convert_to || 'g'
    return [col, { id: `${f.key}__computed`, field: f, numeric: true, computed: true, label: f.label, unit: unitShort(target) }]
  })
  // Suma pól (typ „total”) – kwoty, zawsze 2 miejsca po przecinku; masa przeliczona – do 4
  const fmtComputed = (col, v) => (col.field.type === 'mass' ? formatNumber(v, 4) : formatNumber(v, 2, 2))
  const cellValue = (col, r) =>
    col.computed ? fmtComputed(col, r.computed?.[col.field.key]) : formatValue(col.field, r.values[col.field.key])
  // Suma masy pokazywana pod kolumną wyliczaną, sumy liczb pod swoją kolumną
  const totalFor = (col) => {
    if (col.field.type === 'mass' && !col.computed) return undefined
    const t = data.totals[col.field.key]
    return t === undefined ? undefined : col.computed ? fmtComputed(col, t) : formatNumber(t, 6)
  }

  const pages = Math.max(1, Math.ceil(data.records.length / pageSize))
  const currentPage = Math.min(page, pages) // np. po usunięciu ostatniego rekordu na stronie
  const visible = data.records.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  const hasTotals = Object.keys(data.totals).length > 0
  const colCount = columns.length + 1

  return (
    <div className="records-section">
      {title && <h3 className="section-title">{title}</h3>}

      <div className="card" id={kind === 'snapshot' ? 'nowa-wycena' : undefined}>
        <h3>{formTitle}</h3>
        <RecordForm fields={fields} onSubmit={create} submitLabel="Dodaj" />
      </div>

      {error && <div className="alert">{error}</div>}

      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.id} className={(c.numeric ? 'num' : '') + (c.computed ? ' computed' : '')}>
                  {c.label}
                  {c.unit && <span className="unit"> [{c.unit}]</span>}
                </th>
              ))}
              <th className="actions-col" aria-label="Akcje" />
            </tr>
          </thead>
          <tbody>
            {visible.map((r) =>
              editId === r.id ? (
                <tr key={r.id} className="editing">
                  <td colSpan={colCount}>
                    <RecordForm
                      fields={fields}
                      initial={r.values}
                      onSubmit={(values) => update(r.id, values)}
                      onCancel={() => setEditId(null)}
                      submitLabel="Zapisz"
                    />
                  </td>
                </tr>
              ) : (
                <tr key={r.id} className={r.confirmed_at ? 'confirmed' : ''}>
                  {columns.map((c) => (
                    <td
                      key={c.id}
                      className={(c.numeric ? 'num' : '') + (c.computed ? ' computed' : '') + (['date', 'month', 'year'].includes(c.field.type) ? ' nowrap-cell' : '')}
                    >
                      {cellValue(c, r)}
                    </td>
                  ))}
                  <td className="actions">
                    <RecordInfo record={r} />
                    {r.confirmed_at ? (
                      <span className="badge">✓ Zatwierdzony</span>
                    ) : (
                      <>
                        <button className="link confirm" onClick={() => confirmRecord(r.id)}>
                          Zatwierdź
                        </button>
                        <button className="link" onClick={() => setEditId(r.id)}>
                          Edytuj
                        </button>
                        <button className="link danger" onClick={() => remove(r.id)}>
                          Usuń
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ),
            )}
            {!loading && data.records.length === 0 && (
              <tr>
                <td colSpan={colCount} className="empty">
                  {emptyText || 'Brak rekordów – dodaj pierwszy powyżej.'}
                </td>
              </tr>
            )}
          </tbody>
          {hasTotals && data.records.length > 0 && (
            <tfoot>
              <tr>
                {columns.map((c, i) => {
                  const total = totalFor(c)
                  return (
                    <td key={c.id} className={c.numeric ? 'num' : ''}>
                      {total !== undefined ? total : i === 0 ? (pages > 1 ? 'Suma (wszystkie)' : 'Suma') : ''}
                    </td>
                  )
                })}
                <td />
              </tr>
            </tfoot>
          )}
        </table>
        {data.records.length > 0 && (
          <Pagination
            total={data.records.length}
            page={currentPage}
            pageSize={pageSize}
            onPage={(n) => {
              setPage(n)
              setEditId(null)
            }}
            onPageSize={changePageSize}
          />
        )}
      </div>
    </div>
  )
}
