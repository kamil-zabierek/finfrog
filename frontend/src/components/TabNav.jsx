import { useCallback, useEffect, useRef, useState } from 'react'

// Pozycje menu: zakładka bez kategorii albo grupa (kategoria) z listą zakładek.
// Grupa pojawia się w miejscu swojej pierwszej zakładki.
export function buildEntries(assets) {
  const out = []
  const groups = {}
  for (const a of assets) {
    if (a.category) {
      if (!groups[a.category]) {
        groups[a.category] = { type: 'group', name: a.category, items: [] }
        out.push(groups[a.category])
      }
      groups[a.category].items.push(a)
    } else {
      out.push({ type: 'asset', asset: a })
    }
  }
  return out
}

// Płaska kolejność zakładek – członkowie kategorii zawsze obok siebie
export const flattenEntries = (entries) => entries.flatMap((e) => (e.type === 'group' ? e.items : [e.asset]))

const entryKey = (e) => (e.type === 'group' ? `g:${e.name}` : `a:${e.asset.id}`)

// Przesuwa zakładkę o jedno miejsce: w obrębie kategorii albo między pozycjami menu
export function moveInMenu(assets, asset, delta) {
  const entries = buildEntries(assets)
  if (asset.category) {
    const group = entries.find((e) => e.type === 'group' && e.name === asset.category)
    if (!group) return null
    const i = group.items.findIndex((a) => a.id === asset.id)
    if (i < 0) return null
    const j = i + delta
    if (j < 0 || j >= group.items.length) return null
    ;[group.items[i], group.items[j]] = [group.items[j], group.items[i]]
  } else {
    const i = entries.findIndex((e) => e.type === 'asset' && e.asset.id === asset.id)
    const j = i + delta
    if (j < 0 || j >= entries.length) return null
    ;[entries[i], entries[j]] = [entries[j], entries[i]]
  }
  return flattenEntries(entries)
}

function GroupMenu({ group, rect, activeId, onSelect, onMove, onClose }) {
  const ref = useRef(null)

  useEffect(() => {
    ref.current?.querySelector('[aria-current="page"], [role="menuitem"]')?.focus()
    const onDown = (e) => {
      if (!ref.current?.contains(e.target) && !e.target.closest?.('.group-tab')) onClose()
    }
    const onKey = (e) => e.key === 'Escape' && onClose()
    const onViewport = () => onClose()
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', onViewport)
    window.addEventListener('scroll', onViewport, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onViewport)
      window.removeEventListener('scroll', onViewport, true)
    }
  }, [onClose])

  function onItemKey(e, index) {
    const items = [...ref.current.querySelectorAll('[role="menuitem"]')]
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault()
      onMove(group.items[index], e.key === 'ArrowUp' ? -1 : 1)
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      items[(index + 1) % items.length]?.focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      items[(index - 1 + items.length) % items.length]?.focus()
    }
  }

  const left = Math.min(rect.left, window.innerWidth - 230)
  return (
    <div className="group-menu" role="menu" aria-label={group.name} ref={ref} style={{ top: rect.bottom + 4, left: Math.max(8, left) }}>
      {group.items.map((a, i) => (
        <button
          key={a.id}
          role="menuitem"
          className={'group-item' + (a.id === activeId ? ' active' : '')}
          aria-current={a.id === activeId ? 'page' : undefined}
          title="Alt + ↑ / ↓ zmienia kolejność"
          onClick={() => {
            onSelect(a.id)
            onClose()
          }}
          onKeyDown={(e) => onItemKey(e, i)}
        >
          {a.name}
        </button>
      ))}
    </div>
  )
}

export default function TabNav({ assets, activeId, onSelect, onReorder, onAdd }) {
  const entries = buildEntries(assets)
  const [drag, setDrag] = useState(null) // { key, overKey, after }
  const [open, setOpen] = useState(null) // { name, rect }
  const closeMenu = useCallback(() => setOpen(null), [])

  function moveEntry(key, delta) {
    const i = entries.findIndex((e) => entryKey(e) === key)
    const j = i + delta
    if (i < 0 || j < 0 || j >= entries.length) return
    const list = [...entries]
    ;[list[i], list[j]] = [list[j], list[i]]
    onReorder(flattenEntries(list))
  }

  function drop() {
    if (!drag || !drag.overKey || drag.overKey === drag.key) return setDrag(null)
    const moving = entries.find((e) => entryKey(e) === drag.key)
    const rest = entries.filter((e) => entryKey(e) !== drag.key)
    let at = rest.findIndex((e) => entryKey(e) === drag.overKey)
    if (drag.after) at += 1
    const list = [...rest.slice(0, at), moving, ...rest.slice(at)]
    setDrag(null)
    if (list.some((e, i) => entryKey(e) !== entryKey(entries[i]))) onReorder(flattenEntries(list))
  }

  const dragProps = (key) => ({
    draggable: true,
    onDragStart: (e) => {
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', key)
      setOpen(null)
      setDrag({ key, overKey: null, after: false })
    },
    onDragOver: (e) => {
      if (!drag) return
      e.preventDefault()
      const r = e.currentTarget.getBoundingClientRect()
      const after = e.clientX > r.left + r.width / 2
      if (drag.overKey !== key || drag.after !== after) setDrag({ ...drag, overKey: key, after })
    },
    onDrop: (e) => {
      e.preventDefault()
      drop()
    },
    onDragEnd: () => setDrag(null),
    onKeyDown: (e) => {
      if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
      e.preventDefault()
      moveEntry(key, e.key === 'ArrowLeft' ? -1 : 1)
    },
  })

  const dragClass = (key) =>
    (drag?.key === key ? ' dragging' : '') +
    (drag && drag.overKey === key && drag.key !== key ? (drag.after ? ' drop-after' : ' drop-before') : '')

  const openGroup = open && entries.find((e) => e.type === 'group' && e.name === open.name)

  return (
    <nav className="tabs" aria-label="Zakładki">
      {entries.map((e) => {
        const key = entryKey(e)
        if (e.type === 'asset') {
          return (
            <button
              key={key}
              className={'tab' + (e.asset.id === activeId ? ' active' : '') + dragClass(key)}
              onClick={() => onSelect(e.asset.id)}
              title="Przeciągnij, aby zmienić kolejność (lub Alt + ← / →)"
              {...dragProps(key)}
            >
              {e.asset.name}
            </button>
          )
        }
        const current = e.items.find((a) => a.id === activeId)
        const isOpen = open?.name === e.name
        return (
          <button
            key={key}
            className={'tab group-tab' + (current ? ' active' : '') + (isOpen ? ' open' : '') + dragClass(key)}
            aria-haspopup="menu"
            aria-expanded={isOpen}
            title="Przeciągnij, aby zmienić kolejność (lub Alt + ← / →)"
            onClick={(ev) => setOpen(isOpen ? null : { name: e.name, rect: ev.currentTarget.getBoundingClientRect() })}
            {...dragProps(key)}
          >
            <span className="group-label">
              {e.name}
              <span className="caret" aria-hidden="true">
                ▾
              </span>
            </span>
            {current && <span className="group-current">{current.name}</span>}
          </button>
        )
      })}
      <button className="tab add" onClick={onAdd}>
        + Nowa zakładka
      </button>
      {openGroup && (
        <GroupMenu
          group={openGroup}
          rect={open.rect}
          activeId={activeId}
          onSelect={onSelect}
          onMove={(asset, delta) => {
            const list = moveInMenu(assets, asset, delta)
            if (list) onReorder(list)
          }}
          onClose={closeMenu}
        />
      )}
    </nav>
  )
}
