import { useCallback, useState } from 'react'

// Akcja asynchroniczna formularza: `busy` w trakcie, komunikat błędu po porażce.
// run(fn) zwraca true, gdy fn się udała.
export function useAsyncAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const run = useCallback(async (fn) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      return true
    } catch (e) {
      setError(e.message)
      return false
    } finally {
      setBusy(false)
    }
  }, [])

  return { busy, error, setError, run }
}
