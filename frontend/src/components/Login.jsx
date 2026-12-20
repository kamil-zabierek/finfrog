import { useState } from 'react'
import { api, setToken } from '../api.js'

export default function Login({ onLogin }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const { access_token } = await api('/auth/login', {
        method: 'POST',
        body: { username, password },
      })
      setToken(access_token)
      onLogin(await api('/auth/me'))
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="center">
      <form className="card login" onSubmit={submit}>
        <h1>FinFrog</h1>
        <p className="muted">Zaloguj się, aby zarządzać swoimi aktywami.</p>
        <label>
          Login
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus required />
        </label>
        <label>
          Hasło
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {error && <div className="alert">{error}</div>}
        <button className="btn" disabled={busy}>
          {busy ? 'Logowanie…' : 'Zaloguj'}
        </button>
      </form>
    </div>
  )
}
