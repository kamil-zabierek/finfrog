import { useState } from 'react'
import { formatDate, plural } from '../format.js'
import { valuationOf } from '../valuations.js'
import RecordsSection from './RecordsSection.jsx'
import GoldWidgets from './GoldWidgets.jsx'
import PortfolioChart from './PortfolioChart.jsx'
import MortgagePanel from './MortgagePanel.jsx'
import BudgetView from './budget/BudgetView.jsx'
import SharedView from './SharedView.jsx'
import InfoSections from './InfoCard.jsx'
import IncomeChart from './IncomeChart.jsx'

// Stałe pola wyceny portfela – muszą się zgadzać z SNAPSHOT_FIELDS w backend/app/fields.py
const SNAPSHOT_FIELDS = [
  { key: 'data', label: 'Data', type: 'date', required: true, sum: false },
  { key: 'wartosc', label: 'Wartość portfela', type: 'number', required: true, sum: false },
]

// Alert, gdy ostatnia wycena portfela jest starsza niż 2 miesiące (albo gdy nie ma żadnej)
const STALE_MONTHS = 2

function monthsAgoLabel(n) {
  if (n < 1) return 'mniej niż miesiąc temu'
  if (n === 1) return 'miesiąc temu'
  return `${n} ${plural(n, 'miesiąc', 'miesiące', 'miesięcy')} temu`
}

function StaleValuationAlert({ snapshots }) {
  if (!snapshots) return null
  const dates = snapshots.map((r) => r.values.data).filter(Boolean).sort()
  const last = dates.at(-1)
  const now = new Date()
  const limit = new Date(now.getFullYear(), now.getMonth() - STALE_MONTHS, now.getDate())
  if (last && last >= limit.toLocaleDateString('sv-SE')) return null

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
    text = `Ostatnia wycena portfela jest z ${formatDate(last)} (${monthsAgoLabel(months)}) – starsza niż ${STALE_MONTHS} miesiące.`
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

// Nagłówek strony zakładki: nazwa, opcjonalny opis (np. liczba rekordów) i przyciski
function AssetHeader({ asset, subtitle, onAddInfo, addingInfo, onConfigure }) {
  return (
    <div className="asset-head">
      <h2>{asset.name}</h2>
      {subtitle !== undefined && <span className="muted">{subtitle}</span>}
      <div className="spacer" />
      {onAddInfo && (
        <button
          className="btn ghost"
          onClick={onAddInfo}
          disabled={addingInfo}
          title="Dodaj sekcję informacji (np. dane polisy, kontakt)"
        >
          + Sekcja informacji
        </button>
      )}
      <button className="btn ghost" onClick={onConfigure}>
        ⚙ Konfiguruj zakładkę
      </button>
    </div>
  )
}

export default function AssetView({ asset, onConfigure, onUpdate }) {
  const [entries, setEntries] = useState(null)
  const [snapshots, setSnapshots] = useState(null)
  const [addingInfo, setAddingInfo] = useState(false)
  const type = valuationOf(asset.valuation)
  const v = asset.valuation

  // Udostępnione: zbiór sekcji informacji oznaczonych jako udostępnione
  if (v === 'shared') {
    return (
      <section>
        <AssetHeader asset={asset} onConfigure={onConfigure} />
        <SharedView />
      </section>
    )
  }

  const empty = asset.fields.length === 0 && !v
  const header = (subtitle) => (
    <AssetHeader
      asset={asset}
      subtitle={subtitle}
      onAddInfo={() => setAddingInfo(true)}
      addingInfo={addingInfo}
      onConfigure={onConfigure}
    />
  )
  const info = (
    <InfoSections
      asset={asset}
      onUpdate={onUpdate}
      adding={addingInfo}
      onAddingDone={() => setAddingInfo(false)}
      emptyHint={empty}
    />
  )

  // Budżet ma własny układ: pozycje w wierszach, miesiące w kolumnach
  if (v === 'budget') {
    return (
      <section>
        {header()}
        {info}
        <BudgetView asset={asset} />
      </section>
    )
  }

  const count = entries?.records.length
  return (
    <section>
      {header(entries ? `${count} ${plural(count, 'rekord', 'rekordy', 'rekordów')}` : '…')}
      {info}

      {v === 'gold' && <GoldWidgets assetId={asset.id} refreshKey={entries} />}
      {v === 'mortgage' && <MortgagePanel asset={asset} records={entries?.records} onUpdate={onUpdate} />}
      {v === 'income' && <IncomeChart fields={asset.fields} records={entries?.records} />}
      {v === 'manual' && <StaleValuationAlert snapshots={snapshots?.records} />}
      {v === 'manual' && <PortfolioChart fields={asset.fields} entries={entries?.records} snapshots={snapshots?.records} />}

      <div className={v === 'manual' ? 'sections' : ''} hidden={empty}>
        <RecordsSection
          assetId={asset.id}
          fields={asset.fields}
          title={type.recordsTitle}
          formTitle={type.formTitle}
          onData={setEntries}
        />
        {v === 'manual' && (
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
