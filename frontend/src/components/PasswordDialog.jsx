import { useState } from 'react'
import { api, setToken } from '../api.js'
import Modal from './Modal.jsx'

export default function PasswordDialog({ onClose }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    if (next !== repeat) return setError('Nowe hasła się różnią')
    setBusy(true)
    setError('')
    try {
      const { access_token } = await api('/auth/password', {
        method: 'POST',
        body: { current_password: current, new_password: next },
      })
      setToken(access_token)
      setDone(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Zmiana hasła" onClose={onClose}>
      {done ? (
        <>
          <p>Hasło zostało zmienione. Inne zalogowane sesje zostały wylogowane.</p>
          <div className="row end">
            <button className="btn" onClick={onClose}>
              OK
            </button>
          </div>
        </>
      ) : (
        <form className="stack" onSubmit={submit}>
          <label>
            Obecne hasło
            <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required autoFocus />
          </label>
          <label>
            Nowe hasło (min. 8 znaków)
            <input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={8} required />
          </label>
          <label>
            Powtórz nowe hasło
            <input type="password" value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password" required />
          </label>
          {error && <div className="alert">{error}</div>}
          <div className="row end">
            <button type="button" className="btn ghost" onClick={onClose}>
              Anuluj
            </button>
            <button className="btn" disabled={busy}>
              Zmień hasło
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}
