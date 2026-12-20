import { useState } from 'react'
import { api } from '../api.js'

// Adresy http(s) w tekście jako klikalne linki (otwierane w nowej karcie)
const URL_RE = /(https?:\/\/[^\s]+)/g
function Linkified({ text }) {
  return text.split(URL_RE).map((part, i) =>
    i % 2 === 1 ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="info-link">
        {part}
      </a>
    ) : (
      part
    ),
  )
}

// Dwukropek w „https://” nie jest separatorem „klucz: wartość”
const keySeparator = (text) => {
  let i = text.indexOf(':')
  while (i > 0 && text.slice(i + 1, i + 3) === '//') i = text.indexOf(':', i + 1)
  return i
}

// Linia „klucz: wartość” (klucz do 4 słów) – klucz wyszarzony, wartość pogrubiona;
// linia zakończona dwukropkiem – nagłówek; pozostałe linie jak zwykły tekst
function Line({ text }) {
  // Punkt listy: „- tekst”, „* tekst” albo „• tekst”; „nazwa: wartość” w punkcie – wartość pogrubiona
  const li = text.match(/^\s*[-*•]\s+(.*)$/)
  if (li) {
    const item = li[1]
    const j = item.replace(/https?:\/\//g, (m) => m.replace(':', '\u0000')).lastIndexOf(': ')
    return (
      <div className="info-line info-li">
        <span className="info-bullet" aria-hidden="true">•</span>
        <span>
          {j > 0 ? (
            <>
              <span className="info-key">{item.slice(0, j + 1)}</span>{' '}
              <strong className="nowrap">
                <Linkified text={item.slice(j + 2)} />
              </strong>
            </>
          ) : (
            <Linkified text={item} />
          )}
        </span>
      </div>
    )
  }
  const i = keySeparator(text)
  const key = i > 0 ? text.slice(0, i).trim() : ''
  const value = i > 0 ? text.slice(i + 1).trim() : ''
  if (i > 0 && !value) return <div className="info-line info-heading">{text}</div>
  if (key && key.split(/\s+/).length <= 4) {
    return (
      <div className="info-line">
        <span className="info-key">{text.slice(0, i + 1)}</span>{' '}
        <strong className={value.length <= 40 ? 'nowrap' : undefined}>
          <Linkified text={value} />
        </strong>
      </div>
    )
  }
  return (
    <div className="info-line">
      <Linkified text={text} />
    </div>
  )
}

export function SectionBody({ text }) {
  return (
    <div className="info-body">
      {text.split('\n').map((line, i) => (line.trim() ? <Line key={i} text={line} /> : <div key={i} className="info-gap" />))}
    </div>
  )
}

function SectionCard({ section, index, count, startEditing = false, onSave, onDelete, onMove, onCancelNew }) {
  const [editing, setEditing] = useState(startEditing)
  const [title, setTitle] = useState(section.title)
  const [text, setText] = useState(section.text)
  const [shared, setShared] = useState(!!section.shared)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function save() {
    setBusy(true)
    setError('')
    try {
      await onSave({ title: title.trim(), text, shared })
      setEditing(false)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  function cancel() {
    if (onCancelNew) return onCancelNew()
    setTitle(section.title)
    setText(section.text)
    setShared(!!section.shared)
    setEditing(false)
  }

  if (editing) {
    return (
      <div className="card info-card editing">
        <div className="stack">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Tytuł sekcji, np. Polisa" maxLength={100} autoFocus aria-label="Tytuł sekcji" />
          <textarea
            className="info-textarea"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={Math.max(5, text.split('\n').length + 1)}
            maxLength={5000}
            placeholder={'np.\nnumer polisy: 123\nsuma ubezpieczenia: 100 000 zł'}
            aria-label="Treść sekcji"
          />
          <span className="muted small">
            Linie „nazwa: wartość” są wyróżniane, linia zakończona dwukropkiem to nagłówek, a linia zaczynająca się od „- ” to punkt listy.
          </span>
          <label className="check-label">
            <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
            Udostępnij – pokaż tę sekcję w zakładce „Udostępnione”
          </label>
          {error && <div className="alert">{error}</div>}
          <div className="row">
            {!onCancelNew && (
              <button
                className="btn danger small"
                disabled={busy}
                onClick={() => window.confirm(`Usunąć sekcję „${section.title || 'bez tytułu'}”?`) && onDelete()}
              >
                Usuń sekcję
              </button>
            )}
            <div className="spacer" />
            <button className="btn ghost" onClick={cancel} disabled={busy}>
              Anuluj
            </button>
            <button className="btn" onClick={save} disabled={busy || (!title.trim() && !text.trim())}>
              Zapisz
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="card info-card">
      <div className="widget-head">
        <h3>
          {section.title || 'Informacje'}
          {section.shared && (
            <span className="shared-badge" title="Widoczna w zakładce „Udostępnione”">
              udostępniona
            </span>
          )}
        </h3>
        <span className="info-tools">
          {count > 1 && (
            <>
              <button className="icon-btn tiny" disabled={index === 0} onClick={() => onMove(-1)} aria-label="Przesuń wyżej" title="Przesuń wyżej">
                ↑
              </button>
              <button className="icon-btn tiny" disabled={index === count - 1} onClick={() => onMove(1)} aria-label="Przesuń niżej" title="Przesuń niżej">
                ↓
              </button>
            </>
          )}
          <button className="btn ghost small" onClick={() => setEditing(true)}>
            Edytuj
          </button>
        </span>
      </div>
      <SectionBody text={section.text} />
    </div>
  )
}

/**
 * Sekcje informacji na górze zakładki (np. dane polisy, kontakt, numer umowy).
 * adding – czy pokazać formularz nowej sekcji (sterowane przyciskiem w nagłówku strony)
 */
export default function InfoSections({ asset, onUpdate, adding, onAddingDone, emptyHint = false }) {
  const sections = asset.info_sections ?? []

  async function saveSections(next) {
    const updated = await api(`/assets/${asset.id}`, {
      method: 'PUT',
      body: { name: asset.name, fields: asset.fields, valuation: asset.valuation, info_sections: next },
    })
    onUpdate(updated)
  }

  const move = (i, d) => {
    const next = [...sections]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    saveSections(next)
  }

  if (!sections.length && !adding && !emptyHint) return null

  return (
    <div className="info-sections">
      {sections.map((s, i) => (
        <SectionCard
          key={`${i}:${s.title}`}
          section={s}
          index={i}
          count={sections.length}
          onSave={(sec) => saveSections(sections.map((x, j) => (j === i ? sec : x)))}
          onDelete={() => saveSections(sections.filter((_, j) => j !== i))}
          onMove={(d) => move(i, d)}
        />
      ))}
      {adding && (
        <SectionCard
          key="new"
          section={{ title: sections.length ? '' : 'Informacje', text: '', shared: false }}
          index={sections.length}
          count={sections.length + 1}
          startEditing
          onSave={async (sec) => {
            await saveSections([...sections, sec])
            onAddingDone()
          }}
          onCancelNew={onAddingDone}
        />
      )}
      {!sections.length && !adding && emptyHint && (
        <div className="card muted info-empty">Brak informacji – dodaj sekcję przyciskiem „+ Sekcja informacji” u góry strony.</div>
      )}
    </div>
  )
}
