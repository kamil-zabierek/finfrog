export const PAGE_SIZES = [5, 10, 20, 50]

export default function Pagination({ total, page, pageSize, onPage, onPageSize }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1
  const to = Math.min(total, page * pageSize)

  return (
    <div className="pagination">
      <label className="page-size">
        Pokaż
        <select value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
          {PAGE_SIZES.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        na stronę
      </label>
      <span className="muted">
        {from}–{to} z {total}
      </span>
      <div className="spacer" />
      <button className="btn ghost small" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Poprzednia strona">
        ‹ Poprzednia
      </button>
      <span className="muted page-of">
        Strona {page} z {pages}
      </span>
      <button className="btn ghost small" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Następna strona">
        Następna ›
      </button>
    </div>
  )
}
