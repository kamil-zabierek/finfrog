// Typy zakładek (pole `valuation`) – muszą się zgadzać z `Valuation` w backend/app/schemas.py.
// label – opis w konfiguracji zakładki; recordsTitle / formTitle – nagłówki tabeli i formularza rekordów.
export const VALUATIONS = [
  { value: 'gold', label: 'Złoto – kurs NBP × suma pola „Masa”' },
  {
    value: 'manual',
    label: 'Wyceny ręczne – wartość portfela na dzień + wykres',
    recordsTitle: 'Wpłaty',
    formTitle: 'Nowa wpłata',
  },
  {
    value: 'mortgage',
    label: 'Kredyt – dane kredytu i podsumowanie spłat',
    recordsTitle: 'Spłaty',
    formTitle: 'Nowa spłata',
  },
  { value: 'budget', label: 'Budżet miesięczny – pozycje × miesiące (rachunki)' },
  {
    value: 'income',
    label: 'Dochód – wykres wszystkich kolumn w czasie',
    recordsTitle: 'Miesiące',
    formTitle: 'Nowy miesiąc',
  },
  { value: 'shared', label: 'Udostępnione – sekcje informacji oznaczone do udostępnienia' },
]

const NONE = { value: null, recordsTitle: null, formTitle: 'Nowy rekord' }

export const valuationOf = (value) => ({ ...NONE, ...VALUATIONS.find((v) => v.value === value) })
