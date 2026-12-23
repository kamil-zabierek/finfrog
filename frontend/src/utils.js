// Drobne helpery bez zależności od reszty aplikacji

// Liczba wpisana przez użytkownika -> zapis z kropką: spacje (separator tysięcy) usunięte, przecinek -> kropka
export const normalizeNumber = (value) => String(value ?? '').replace(/\s/g, '').replace(',', '.')

// Kopia listy z zamienionymi miejscami elementami i, j (przesuwanie w górę / w dół)
export function swap(list, i, j) {
  const out = [...list]
  ;[out[i], out[j]] = [out[j], out[i]]
  return out
}
