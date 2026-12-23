const TOKEN_KEY = 'finfrog_token'

export const getToken = () => localStorage.getItem(TOKEN_KEY)
export const setToken = (token) =>
  token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY)

let onUnauthorized = () => {}
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn
}

function formatDetail(detail) {
  if (!detail) return null
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) return detail.map((e) => e.msg).join('; ')
  return JSON.stringify(detail)
}

export async function api(path, { method = 'GET', body } = {}) {
  const headers = {}
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  if (res.status === 401 && token) {
    setToken(null)
    onUnauthorized()
  }
  if (!res.ok) {
    let message = `Błąd serwera (${res.status})`
    try {
      message = formatDetail((await res.json()).detail) || message
    } catch {
      /* odpowiedź bez JSON-a */
    }
    throw new Error(message)
  }
  return res.status === 204 ? null : res.json()
}

// Zmiana części ustawień zakładki. PUT /assets/{id} wymaga nazwy, pól i typu,
// więc uzupełniamy je z obecnej zakładki; settings / info_sections / category pominięte = bez zmian.
export const updateAsset = (asset, patch) =>
  api(`/assets/${asset.id}`, {
    method: 'PUT',
    body: { name: asset.name, fields: asset.fields, valuation: asset.valuation, ...patch },
  })
