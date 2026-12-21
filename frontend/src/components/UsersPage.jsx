import { useEffect, useState } from 'react'
import { api } from '../api.js'

const fmt = (iso) =>
  iso
    ? new Date(iso).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : null

function ago(iso) {
  if (!iso) return ''
  const min = Math.round((Date.now() - new Date(iso)) / 60000)
  if (min < 1) return 'przed chwilą'
  if (min < 60) return `${min} min temu`
  const h = Math.round(min / 60)
  if (h < 24) return `${h} godz. temu`
  const d = Math.round(h / 24)
  return d === 1 ? 'wczoraj' : `${d} dni temu`
}

const ROLES = { owner: 'Właściciel', guest: 'Gość' }
const ROLE_HINTS = { owner: 'Pełny dostęp', guest: 'Widzi tylko zakładkę „Udostępnione”' }

// Lista użytkowników: właściciel i jego goście, z datą ostatniego logowania
export default function UsersPage({ currentUser }) {
  const [users, setUsers] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api('/users')
      .then(setUsers)
      .catch((e) => setError(e.message))
  }, [])

  return (
    <section>
      <div className="asset-head">
        <h2>Użytkownicy</h2>
        {users && <span className="muted">{users.length}</span>}
      </div>
      {error && <div className="alert">{error}</div>}
      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Login</th>
              <th>Rola</th>
              <th>Utworzono</th>
              <th>Ostatnie logowanie</th>
            </tr>
          </thead>
          <tbody>
            {!users && !error && (
              <tr>
                <td colSpan={4} className="empty">
                  Ładowanie…
                </td>
              </tr>
            )}
            {users?.map((u) => (
              <tr key={u.id}>
                <td>
                  {u.username}
                  {u.id === currentUser.id && <span className="muted small"> (Ty)</span>}
                </td>
                <td>
                  <span className={'role-badge role-' + u.role} title={ROLE_HINTS[u.role]}>
                    {ROLES[u.role] ?? u.role}
                  </span>
                </td>
                <td className="nowrap-cell">{fmt(u.created_at) ?? '—'}</td>
                <td className="nowrap-cell">
                  {u.last_login_at ? (
                    <>
                      {fmt(u.last_login_at)} <span className="muted small">· {ago(u.last_login_at)}</span>
                    </>
                  ) : (
                    <span className="muted">jeszcze się nie logował(a)</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        Gościa dodasz w terminalu: <code>make guest GUEST=adres@email</code>. Ostatnie logowanie jest zapisywane od 21.12.2026.
      </p>
    </section>
  )
}
