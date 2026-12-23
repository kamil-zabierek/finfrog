import { useCallback, useEffect, useState } from 'react'
import { api } from '../api.js'
import { formatDateTime } from '../format.js'
import { useAsyncAction } from '../hooks/useAsyncAction.js'
import Modal from './Modal.jsx'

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
const ROLE_HINTS = { owner: 'Pełny dostęp do własnych danych', guest: 'Widzi tylko zakładkę „Udostępnione”' }

// Lista użytkowników z datą ostatniego logowania.
// Administrator widzi wszystkie konta i nimi zarządza; pozostali właściciele – siebie i swoich gości.
export default function UsersPage({ currentUser }) {
  const [users, setUsers] = useState(null)
  const [error, setError] = useState('')
  const [dialog, setDialog] = useState(null) // null | { type: 'create' } | { type: 'password', user }
  const admin = currentUser.is_admin

  const load = useCallback(() => {
    api('/users')
      .then((list) => {
        setUsers(list)
        setError('')
      })
      .catch((e) => setError(e.message))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function act(fn) {
    try {
      await fn()
      load()
    } catch (e) {
      setError(e.message)
    }
  }

  function toggleAdmin(u) {
    const question = u.is_admin
      ? `Odebrać kontu „${u.username}” uprawnienia administratora?`
      : `Nadać kontu „${u.username}” uprawnienia administratora? Będzie mógł(a) zarządzać wszystkimi kontami.`
    if (window.confirm(question)) act(() => api(`/users/${u.id}`, { method: 'PATCH', body: { is_admin: !u.is_admin } }))
  }

  function remove(u) {
    const guests = users.filter((g) => g.owner_id === u.id).map((g) => g.username)
    const question =
      u.role === 'owner'
        ? `Usunąć konto „${u.username}” razem ze wszystkimi zakładkami i danymi` +
          (guests.length ? ` oraz gośćmi: ${guests.join(', ')}` : '') +
          '? Tego nie da się cofnąć.'
        : `Usunąć konto gościa „${u.username}”?`
    if (window.confirm(question)) act(() => api(`/users/${u.id}`, { method: 'DELETE' }))
  }

  const owners = users?.filter((u) => u.role === 'owner') ?? []
  const columns = admin ? 5 : 4

  return (
    <section>
      <div className="asset-head">
        <h2>Użytkownicy</h2>
        {users && <span className="muted">{users.length}</span>}
        {admin && (
          <>
            <div className="spacer" />
            <button className="btn" onClick={() => setDialog({ type: 'create' })} disabled={!users}>
              Dodaj użytkownika
            </button>
          </>
        )}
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
              {admin && <th />}
            </tr>
          </thead>
          <tbody>
            {!users && !error && (
              <tr>
                <td colSpan={columns} className="empty">
                  Ładowanie…
                </td>
              </tr>
            )}
            {users?.map((u) => {
              const self = u.id === currentUser.id
              return (
                <tr key={u.id}>
                  <td>
                    {u.username}
                    {self && <span className="muted small"> (Ty)</span>}
                  </td>
                  <td>
                    <span className="row role-cell">
                      <span className={'role-badge role-' + u.role} title={ROLE_HINTS[u.role]}>
                        {ROLES[u.role] ?? u.role}
                      </span>
                      {u.is_admin && (
                        <span className="role-badge role-admin" title="Zarządza wszystkimi kontami">
                          Administrator
                        </span>
                      )}
                      {u.role === 'guest' && u.owner_username && (
                        <span className="muted small">konta {u.owner_username}</span>
                      )}
                    </span>
                  </td>
                  <td className="nowrap-cell">{formatDateTime(u.created_at) || '—'}</td>
                  <td className="nowrap-cell">
                    {u.last_login_at ? (
                      <>
                        {formatDateTime(u.last_login_at)} <span className="muted small">· {ago(u.last_login_at)}</span>
                      </>
                    ) : (
                      <span className="muted">jeszcze się nie logował(a)</span>
                    )}
                  </td>
                  {admin && (
                    <td className="actions">
                      {!self && (
                        <>
                          <button className="link" onClick={() => setDialog({ type: 'password', user: u })}>
                            Hasło
                          </button>
                          {u.role === 'owner' && (
                            <button className="link" onClick={() => toggleAdmin(u)}>
                              {u.is_admin ? 'Odbierz admina' : 'Nadaj admina'}
                            </button>
                          )}
                          <button className="link danger" onClick={() => remove(u)}>
                            Usuń
                          </button>
                        </>
                      )}
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        {admin
          ? 'Reset hasła wylogowuje wszystkie sesje danego konta. Własne hasło zmienisz przyciskiem „Zmień hasło”.'
          : 'Konta dodaje i usuwa administrator.'}{' '}
        Ostatnie logowanie jest zapisywane od 21.12.2026.
      </p>

      {dialog?.type === 'create' && (
        <CreateUserDialog
          owners={owners}
          defaultOwnerId={currentUser.id}
          onClose={() => setDialog(null)}
          onCreated={() => {
            setDialog(null)
            load()
          }}
        />
      )}
      {dialog?.type === 'password' && <ResetPasswordDialog user={dialog.user} onClose={() => setDialog(null)} />}
    </section>
  )
}

// Hasło wpisane dwa razy – wspólne dla tworzenia konta i resetu hasła
function PasswordFields({ password, setPassword, repeat, setRepeat }) {
  return (
    <>
      <label>
        Hasło (min. 8 znaków)
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={8} required />
      </label>
      <label>
        Powtórz hasło
        <input type="password" value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password" required />
      </label>
    </>
  )
}

function CreateUserDialog({ owners, defaultOwnerId, onClose, onCreated }) {
  const [username, setUsername] = useState('')
  const [role, setRole] = useState('owner')
  const [ownerId, setOwnerId] = useState(defaultOwnerId)
  const [isAdmin, setIsAdmin] = useState(false)
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const { busy, error, setError, run } = useAsyncAction()

  function submit(e) {
    e.preventDefault()
    if (password !== repeat) return setError('Hasła się różnią')
    const body =
      role === 'guest'
        ? { username, password, role, owner_id: Number(ownerId) }
        : { username, password, role, is_admin: isAdmin }
    run(async () => {
      await api('/users', { method: 'POST', body })
      onCreated()
    })
  }

  return (
    <Modal title="Nowy użytkownik" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <label>
          Login
          <input value={username} onChange={(e) => setUsername(e.target.value)} maxLength={64} autoComplete="off" required autoFocus />
        </label>
        <label>
          Rola
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="owner">Właściciel – własne zakładki z domyślnym zestawem</option>
            <option value="guest">Gość – tylko zakładka „Udostępnione”</option>
          </select>
        </label>
        {role === 'guest' ? (
          <label>
            Czyje udostępnione sekcje widzi
            <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
              {owners.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.username}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="check-label">
            <input type="checkbox" checked={isAdmin} onChange={(e) => setIsAdmin(e.target.checked)} />
            Administrator (zarządza wszystkimi kontami)
          </label>
        )}
        <PasswordFields password={password} setPassword={setPassword} repeat={repeat} setRepeat={setRepeat} />
        {error && <div className="alert">{error}</div>}
        <div className="row end">
          <button type="button" className="btn ghost" onClick={onClose}>
            Anuluj
          </button>
          <button className="btn" disabled={busy}>
            Dodaj
          </button>
        </div>
      </form>
    </Modal>
  )
}

function ResetPasswordDialog({ user, onClose }) {
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [done, setDone] = useState(false)
  const { busy, error, setError, run } = useAsyncAction()

  function submit(e) {
    e.preventDefault()
    if (password !== repeat) return setError('Hasła się różnią')
    run(async () => {
      await api(`/users/${user.id}/password`, { method: 'PUT', body: { password } })
      setDone(true)
    })
  }

  return (
    <Modal title={`Nowe hasło: ${user.username}`} onClose={onClose}>
      {done ? (
        <>
          <p>Hasło zostało zmienione, a sesje tego konta wylogowane. Przekaż nowe hasło użytkownikowi.</p>
          <div className="row end">
            <button className="btn" onClick={onClose}>
              OK
            </button>
          </div>
        </>
      ) : (
        <form className="stack" onSubmit={submit}>
          <PasswordFields password={password} setPassword={setPassword} repeat={repeat} setRepeat={setRepeat} />
          {error && <div className="alert">{error}</div>}
          <div className="row end">
            <button type="button" className="btn ghost" onClick={onClose}>
              Anuluj
            </button>
            <button className="btn" disabled={busy}>
              Ustaw hasło
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}
