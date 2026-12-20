import { useState } from 'react'
import RecordsSection from './RecordsSection.jsx'
import GoldWidgets from './GoldWidgets.jsx'
import PortfolioChart from './PortfolioChart.jsx'
import MortgagePanel from './MortgagePanel.jsx'
import BudgetView from './BudgetView.jsx'
import SharedView from './SharedView.jsx'
import InfoSections from './InfoCard.jsx'
import IncomeChart from './IncomeChart.jsx'

// Stałe pola wyceny portfela – muszą się zgadzać z SNAPSHOT_FIELDS w backendzie
const SNAPSHOT_FIELDS = [
  { key: 'data', label: 'Data', type: 'date', required: true, sum: false },
  { key: 'wartosc', label: 'Wartość portfela', type: 'number', required: true, sum: false },
]

// Alert, gdy ostatnia wycena portfela jest starsza niż 2 miesiące (albo gdy nie ma żadnej)
const STALE_MONTHS = 2

function monthsAgoLabel(n) {
  if (n < 1) return 'mniej niż miesiąc temu'
  if (n === 1) return 'miesiąc temu'
  const last = n % 10
  const lastTwo = n % 100
  return `${n} ${last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? 'miesiące' : 'miesięcy'} temu`
}

function StaleValuationAlert({ snapshots }) {
  if (!snapshots) return null
  const dates = snapshots.map((r) => r.values.data).filter(Boolean).sort()
  const last = dates.at(-1)
  const now = new Date()
  const limit = new Date(now.getFullYear(), now.getMonth() - STALE_MONTHS, now.getDate())
  const limitIso = limit.toLocaleDateString('sv-SE')
  if (last && last >= limitIso) return null

  const scrollToForm = () => {
    const form = document.getElementById('nowa-wycena')
    if (!form) return
    form.scrollIntoView({ block: 'center' })
    form.querySelector('input')?.focus({ preventScroll: true })
  }
  let text
  if (!last) {
    text = 'Nie ma jeszcze żadnej wyceny portfela.'
  } else {
    const [y, m, d] = last.split('-').map(Number)
    const months = (now.getFullYear() - y) * 12 + (now.getMonth() + 1 - m) - (now.getDate() < d ? 1 : 0)
    text = `Ostatnia wycena portfela jest z ${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}.${y} (${monthsAgoLabel(months)}) – starsza niż ${STALE_MONTHS} miesiące.`
  }
  return (
    <div className="alert stale-alert" role="alert">
      <span aria-hidden="true">⚠</span>
      <span className="stale-text">{text}</span>
      <button className="btn danger small" onClick={scrollToForm}>
        Dodaj wycenę
      </button>
    </div>
  )
}

function recordsLabel(n) {
  const last = n % 10
  const lastTwo = n % 100
  if (n === 1) return '1 rekord'
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return `${n} rekordy`
  return `${n} rekordów`
}

export default function AssetView({ asset, onConfigure, onUpdate, onNavigate }) {
  const [entries, setEntries] = useState(null)
  const [snapshots, setSnapshots] = useState(null)
  const [addingInfo, setAddingInfo] = useState(false)
  const info = (emptyHint = false) => (
    <InfoSections asset={asset} onUpdate={onUpdate} adding={addingInfo} onAddingDone={() => setAddingInfo(false)} emptyHint={emptyHint} />
  )
  const manual = asset.valuation === 'manual'
  const mortgage = asset.valuation === 'mortgage'
  const empty = asset.fields.length === 0 && !asset.valuation
  const income = asset.valuation === 'income'

  // Udostępnione: zbiór sekcji informacji oznaczonych jako udostępnione
  if (asset.valuation === 'shared') {
    return (
      <section>
        <div className="asset-head">
          <h2>{asset.name}</h2>
          <div className="spacer" />
          <button className="btn ghost" onClick={onConfigure}>
            ⚙ Konfiguruj zakładkę
          </button>
        </div>
        <SharedView />
      </section>
    )
  }

  // Budżet ma własny układ: pozycje w wierszach, miesiące w kolumnach
  if (asset.valuation === 'budget') {
    return (
      <section>
        <div className="asset-head">
          <h2>{asset.name}</h2>
          <div className="spacer" />
          <button className="btn ghost" onClick={() => setAddingInfo(true)} disabled={addingInfo} title="Dodaj sekcję informacji (np. dane polisy, kontakt)">
            + Sekcja informacji
          </button>
          <button className="btn ghost" onClick={onConfigure}>
            ⚙ Konfiguruj zakładkę
          </button>
        </div>
        {info()}
        <BudgetView asset={asset} />
      </section>
    )
  }

  return (
    <section>
      <div className="asset-head">
        <h2>{asset.name}</h2>
        <span className="muted">{entries ? recordsLabel(entries.records.length) : '…'}</span>
        <div className="spacer" />
        <button className="btn ghost" onClick={() => setAddingInfo(true)} disabled={addingInfo} title="Dodaj sekcję informacji (np. dane polisy, kontakt)">
          + Sekcja informacji
        </button>
        <button className="btn ghost" onClick={onConfigure}>
          ⚙ Konfiguruj zakładkę
        </button>
      </div>

      {info(empty)}


      {asset.valuation === 'gold' && <GoldWidgets assetId={asset.id} refreshKey={entries} />}

      {mortgage && <MortgagePanel asset={asset} records={entries?.records} onUpdate={onUpdate} />}

      {income && <IncomeChart fields={asset.fields} records={entries?.records} />}

      {manual && <StaleValuationAlert snapshots={snapshots?.records} />}

      {manual && <PortfolioChart fields={asset.fields} entries={entries?.records} snapshots={snapshots?.records} />}

      <div className={manual ? 'sections' : ''} hidden={empty}>
        <RecordsSection
          assetId={asset.id}
          fields={asset.fields}
          title={manual ? 'Wpłaty' : mortgage ? 'Spłaty' : income ? 'Miesiące' : null}
          formTitle={manual ? 'Nowa wpłata' : mortgage ? 'Nowa spłata' : income ? 'Nowy miesiąc' : 'Nowy rekord'}
          onData={setEntries}
        />
        {manual && (
          <RecordsSection
            assetId={asset.id}
            kind="snapshot"
            fields={SNAPSHOT_FIELDS}
            title="Wyceny portfela"
            formTitle="Nowa wycena"
            emptyText="Brak wycen – wpisz wartość portfela na wybrany dzień."
            onData={setSnapshots}
          />
        )}
      </div>
    </section>
  )
}
