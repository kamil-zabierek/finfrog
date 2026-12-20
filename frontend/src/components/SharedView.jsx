import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { SectionBody } from './InfoCard.jsx'

// Karta sekcji – wygląda tak samo jak na stronie, tylko bez przycisków edycji
function SharedSection({ section }) {
  return (
    <div className="card info-card">
      <div className="widget-head">
        <h3>{section.title || 'Informacje'}</h3>
      </div>
      <SectionBody text={section.text} />
    </div>
  )
}

function PageBlock({ page }) {
  return (
    <div className="shared-page">
      <h4 className="shared-page-title">{page.name}</h4>
      <div className="info-sections">
        {page.sections.map((s, i) => (
          <SharedSection key={i} section={s} />
        ))}
      </div>
    </div>
  )
}

// Zakładka „Udostępnione”: sekcje oznaczone jako udostępnione, pogrupowane wg kategorii menu, a w nich wg stron.
// Dane z /api/shared – serwer zwraca tylko udostępnione sekcje (także dla konta gościa).
export default function SharedView() {
  const [groups, setGroups] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api('/shared')
      .then(setGroups)
      .catch((e) => setError(e.message))
  }, [])

  if (error) return <div className="alert">{error}</div>
  if (!groups) return <div className="card muted">Ładowanie…</div>

  if (!groups.length) {
    return <div className="card muted info-empty">Nie ma jeszcze udostępnionych informacji.</div>
  }

  return (
    <div className="shared">
      {groups.map((g, i) => (
        <section key={g.category ?? `page-${i}`} className="shared-group">
          {g.category && <h3 className="shared-group-title">{g.category}</h3>}
          {g.pages.map((p, j) => (
            <PageBlock key={j} page={p} />
          ))}
        </section>
      ))}
    </div>
  )
}
