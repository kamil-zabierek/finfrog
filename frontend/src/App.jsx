import { useCallback, useEffect, useState } from 'react'
import { api, getToken, setToken, setUnauthorizedHandler } from './api.js'
import Login from './components/Login.jsx'
import AssetView from './components/AssetView.jsx'
import AssetEditor from './components/AssetEditor.jsx'
import PasswordDialog from './components/PasswordDialog.jsx'
import SharedView from './components/SharedView.jsx'
import UsersPage from './components/UsersPage.jsx'
import TabNav, { buildEntries, flattenEntries, moveInMenu } from './components/TabNav.jsx'

const TAB_KEY = 'finfrog_tab'

export default function App() {
  const [user, setUser] = useState(null)
  const [checking, setChecking] = useState(() => !!getToken())

  useEffect(() => {
    setUnauthorizedHandler(() => setUser(null))
    if (getToken()) {
      api('/auth/me')
        .then(setUser)
        .catch(() => {})
        .finally(() => setChecking(false))
    }
  }, [])

  const logout = () => {
    setToken(null)
    setUser(null)
  }

  let screen
  if (checking) screen = <div className="center muted">Ładowanie…</div>
  else if (!user) screen = <Login onLogin={setUser} />
  else if (user.role === 'guest') screen = <GuestMain user={user} onLogout={logout} />
  else screen = <Main user={user} onLogout={logout} />

  return (
    <div className="page">
      {screen}
      <Footer />
    </div>
  )
}

// Stopka – na każdym ekranie (logowanie, gość, aplikacja)
function Footer() {
  return <footer className="site-footer">© {new Date().getFullYear()} Frog Labs &amp; Klaudiusz</footer>
}

// Konto gościa: tylko podgląd udostępnionych sekcji, bez menu i edycji
function GuestMain({ user, onLogout }) {
  const [passwordOpen, setPasswordOpen] = useState(false)
  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">FinFrog</div>
        <div className="spacer" />
        <span className="muted user">{user.username}</span>
        <button className="btn ghost" onClick={() => setPasswordOpen(true)}>
          Zmień hasło
        </button>
        <button className="btn ghost" onClick={onLogout}>
          Wyloguj
        </button>
      </header>
      <main className="content">
        <section>
          <div className="asset-head">
            <h2>Udostępnione</h2>
          </div>
          <SharedView />
        </section>
      </main>
      {passwordOpen && <PasswordDialog onClose={() => setPasswordOpen(false)} />}
    </div>
  )
}

function Main({ user, onLogout }) {
  const [assets, setAssets] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [activeId, setActiveId] = useState(() => Number(localStorage.getItem(TAB_KEY)) || null)
  const [editing, setEditing] = useState(null) // null | { asset?: Asset }
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [error, setError] = useState('')
  const [page, setPage] = useState('assets') // 'assets' | 'users'

  const load = useCallback(async () => {
    try {
      setAssets(await api('/assets'))
      setError('')
    } catch (e) {
      setError(e.message)
    } finally {
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const active = assets.find((a) => a.id === activeId) ?? assets[0]

  useEffect(() => {
    if (active) localStorage.setItem(TAB_KEY, String(active.id))
  }, [active?.id])

  async function saveAsset(data) {
    let next
    if (editing.asset) {
      const updated = await api(`/assets/${editing.asset.id}`, { method: 'PUT', body: data })
      next = assets.map((a) => (a.id === updated.id ? updated : a))
    } else {
      const created = await api('/assets', { method: 'POST', body: data })
      next = [...assets, created]
      setActiveId(created.id)
    }
    // Zakładki jednej kategorii zawsze obok siebie (grupa w miejscu pierwszej z nich)
    const ordered = flattenEntries(buildEntries(next))
    if (ordered.some((a, i) => a.id !== next[i].id)) await saveOrder(ordered)
    else setAssets(next)
    setEditing(null)
  }

  async function deleteAsset(asset) {
    await api(`/assets/${asset.id}`, { method: 'DELETE' })
    setAssets((list) => list.filter((a) => a.id !== asset.id))
    setEditing(null)
  }

  async function saveOrder(reordered) {
    setAssets(reordered)
    try {
      await api('/assets/order', { method: 'PUT', body: { ids: reordered.map((a) => a.id) } })
    } catch (e) {
      setError(e.message)
      load()
    }
  }

  function moveAsset(asset, delta) {
    const list = moveInMenu(assets, asset, delta)
    if (list) saveOrder(list)
  }

  const categories = [...new Set(assets.map((a) => a.category).filter(Boolean))]

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">FinFrog</div>
        <div className="spacer" />
        <span className="muted user">{user.username}</span>
        <button
          className={'btn ghost' + (page === 'users' ? ' active-nav' : '')}
          onClick={() => setPage(page === 'users' ? 'assets' : 'users')}
          aria-pressed={page === 'users'}
        >
          Użytkownicy
        </button>
        <button className="btn ghost" onClick={() => setPasswordOpen(true)}>
          Zmień hasło
        </button>
        <button className="btn ghost" onClick={onLogout}>
          Wyloguj
        </button>
      </header>

      <TabNav
        assets={assets}
        activeId={page === 'assets' ? active?.id : null}
        onSelect={(id) => {
          setActiveId(id)
          setPage('assets')
        }}
        onReorder={saveOrder}
        onAdd={() => setEditing({})}
      />

      <main className="content">
        {error && <div className="alert">{error}</div>}
        {page === 'users' ? (
          <UsersPage currentUser={user} />
        ) : active ? (
          <AssetView
            key={`${active.id}:${JSON.stringify(active.fields)}`}
            asset={active}
            onConfigure={() => setEditing({ asset: active })}
            onUpdate={(updated) => setAssets((list) => list.map((a) => (a.id === updated.id ? updated : a)))}
            onNavigate={setActiveId}
          />
        ) : (
          loaded && (
            <div className="empty-state">
              <p>Nie masz jeszcze żadnych zakładek.</p>
              <button className="btn" onClick={() => setEditing({})}>
                Dodaj pierwszą zakładkę
              </button>
            </div>
          )
        )}
      </main>

      {editing && (
        <AssetEditor
          asset={editing.asset}
          categories={categories}
          canMoveLeft={!!editing.asset && !!moveInMenu(assets, editing.asset, -1)}
          canMoveRight={!!editing.asset && !!moveInMenu(assets, editing.asset, 1)}
          onMove={(delta) => moveAsset(editing.asset, delta)}
          onSave={saveAsset}
          onDelete={deleteAsset}
          onClose={() => setEditing(null)}
        />
      )}
      {passwordOpen && <PasswordDialog onClose={() => setPasswordOpen(false)} />}
    </div>
  )
}
