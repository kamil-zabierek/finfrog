import { useState } from 'react'
import { api } from '../../api.js'
import { swap } from '../../utils.js'

const rowKey = (r) => JSON.stringify([r.id, r.label, r.note || '', r.kind, !!r.hidden])

/**
 * Szkic edycji pozycji budżetu: zmiany trafiają do bazy dopiero po „Zapisz zmiany”,
 * jednym żądaniem PUT /rows (serwer zapisuje całą listę albo nic).
 * data – aktualny stan budżetu; onSaved(state) – nowy stan po zapisie; setError – komunikat błędu.
 */
export function useRowDraft({ data, base, onSaved, setError }) {
  const [draft, setDraft] = useState(null) // null | { rows, deleted, nextId }
  const [saving, setSaving] = useState(false)
  const editing = draft !== null

  const dirty =
    editing && (draft.deleted.length > 0 || draft.rows.map(rowKey).join('|') !== data.rows.map(rowKey).join('|'))

  const ops = {
    update: (id, patch) => setDraft((d) => ({ ...d, rows: d.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) })),
    move: (index, delta) => setDraft((d) => ({ ...d, rows: swap(d.rows, index, index + delta) })),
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

  function start() {
    setError('')
    setDraft({ rows: data.rows.map((r) => ({ ...r })), deleted: [], nextId: 1 })
  }

  function cancel() {
    if (dirty && !window.confirm('Odrzucić niezapisane zmiany pozycji?')) return
    setDraft(null)
  }

  async function save() {
    const empty = draft.rows.find((r) => r.kind !== 'separator' && !r.label.trim())
    if (empty) return setError('Każda pozycja (poza separatorem) musi mieć nazwę')
    if (draft.deleted.length) {
      const names = draft.deleted.map((id) => data.rows.find((r) => r.id === id)?.label || 'separator').join(', ')
      if (!window.confirm(`Usunąć pozycje: ${names} – razem z ich kwotami we wszystkich miesiącach?`)) return
    }
    setSaving(true)
    setError('')
    try {
      const rows = draft.rows.map((r) => ({
        id: r.isNew ? null : r.id,
        label: r.label.trim(),
        note: r.note || null,
        kind: r.kind,
        hidden: !!r.hidden,
      }))
      onSaved(await api(`${base}/rows`, { method: 'PUT', body: { rows } }))
      setDraft(null)
    } catch (e) {
      setError(e.message) // nic nie zostało zapisane – szkic zostaje do poprawienia
    } finally {
      setSaving(false)
    }
  }

  return { editing, rows: editing ? draft.rows : (data?.rows ?? []), dirty, saving, ops, start, cancel, save }
}
