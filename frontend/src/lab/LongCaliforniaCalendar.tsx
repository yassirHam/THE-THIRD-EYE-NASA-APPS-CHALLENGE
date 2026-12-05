import { useEffect, useMemo, useState } from 'react'

export interface LongCaMonth {
  period: string
  year: number
  month: number
  label: string
  era_id: string
  era_label: string
  days_in_month: number
  sealed: boolean
  aqua_days: number | null
  aqua_d: number | null
  aqua_o: number | null
  aqua_rate: number | null
  viirs_days: number | null
  viirs_d: number | null
  viirs_o: number | null
  viirs_rate: number | null
  aqua_status: string
  viirs_status: string
  calibrated_comparisons_available: boolean
}

export interface LongCaArtifact {
  schema_version: string
  region_id: string
  region_name: string
  n_fp_cells: number
  unit: string
  span: string
  source_products: string[]
  source_parquet_sha256: string
  n_total_months: number
  n_modis_observed_months: number
  n_viirs_observed_months: number
  n_sealed_months: number
  era_counts: Record<string, number>
  months: LongCaMonth[]
}

const ERA_META: Array<{ id: string; short: string; range: string; cls: string; note: string }> = [
  { id: 'all', short: 'All 282 months', range: '2002–2025', cls: 'all', note: 'Full 23.5-year NASA Aqua MODIS & Suomi NPP VIIRS California record.' },
  { id: 'modis_only_2002_2011', short: 'MODIS-only', range: '2002–2011', cls: 'modis', note: 'Before VIIRS existed: same-sensor Aqua MODIS history is readable directly without cross-sensor assumptions.' },
  { id: 'early_overlap_2012_2015', short: 'Early overlap', range: '2012–2015', cls: 'overlap', note: 'Both Aqua MODIS and Suomi NPP VIIRS flying; pre-calibration reference years.' },
  { id: 'calibration_fit_2016_2018', short: 'Calibration fit', range: '2016–2018', cls: 'overlap', note: 'Trains California a_H (1.473×) and Residual AI weights.' },
  { id: 'sealed_holdout_2020_2021', short: 'Sealed holdout', range: '2020–2021', cls: 'sealed', note: 'Excluded from tuning; evaluated once offline (eval/sealed_2020_2021/).' },
  { id: 'calibrated_live_2022_2025', short: 'Calibrated live', range: '2022–2025', cls: 'live', note: 'Calibrated cross-sensor comparisons & missing-day coverage gate active.' },
]

function downloadText(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export default function LongCaliforniaCalendar({ initialEra = 'all' }: { initialEra?: string }) {
  const [data, setData] = useState<LongCaArtifact | null>(null)
  const [eraFilter, setEraFilter] = useState<string>(initialEra)
  const [sensorView, setSensorView] = useState<'aqua' | 'viirs'>('aqua')
  const [selectedPeriod, setSelectedPeriod] = useState<string>('2008-06')

  useEffect(() => {
    setEraFilter(initialEra)
  }, [initialEra])

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}artifacts/ieee_benchmark/california_long_calendar_2002_2025.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: LongCaArtifact | null) => {
        if (d) setData(d)
      })
      .catch(() => {})
  }, [])

  const visibleMonths = useMemo(() => {
    if (!data) return []
    return eraFilter === 'all' ? data.months : data.months.filter((m) => m.era_id === eraFilter)
  }, [data, eraFilter])

  const selected = useMemo(() => {
    if (!data) return null
    return visibleMonths.find((m) => m.period === selectedPeriod)
      ?? visibleMonths.find((m) => !m.sealed && (sensorView === 'aqua' ? m.aqua_rate !== null : m.viirs_rate !== null))
      ?? visibleMonths[0]
      ?? null
  }, [data, visibleMonths, selectedPeriod, sensorView])

  const maxRate = useMemo(() => {
    let mx = 0.05
    for (const m of visibleMonths) {
      const v = sensorView === 'aqua' ? m.aqua_rate : m.viirs_rate
      if (v !== null && v > mx) mx = v
    }
    return mx
  }, [visibleMonths, sensorView])

  if (!data) {
    return (
      <section className="wb__orientation">
        <h2>Loading California 2002–2025 historical calendar…</h2>
      </section>
    )
  }

  const activeEraMeta = ERA_META.find((e) => e.id === eraFilter) ?? ERA_META[0]

  const exportMonthMd = (m: LongCaMonth) => {
    const md = [
      `# THE THIRD EYE — California Historical Month Evidence (${m.label})`,
      ``,
      `- **Region:** ${data.region_name} (\`${data.region_id}\`, ${data.n_fp_cells.toLocaleString()} 1 km land cells)`,
      `- **Period:** ${m.label} (\`${m.period}\`, ${m.days_in_month} calendar days)`,
      `- **Historical Era:** ${m.era_label}`,
      `- **Calibrated Cross-Sensor Comparisons Available:** ${m.calibrated_comparisons_available ? 'Yes (complete dual-sensor month, 2022–2025)' : m.sealed ? 'Sealed holdout (2020–2021)' : 'No (single-sensor / pre-calibration / partial month)'}`,
      `- **MODIS Aqua (MYD14A1):** ${m.sealed ? 'Sealed' : `${m.aqua_rate ?? 'Unavailable'} (${m.aqua_days}/${m.days_in_month} days · D=${m.aqua_d?.toLocaleString()} · O=${m.aqua_o?.toLocaleString()} · status=${m.aqua_status})`}`,
      `- **VIIRS SNPP (VNP14A1):** ${m.sealed ? 'Sealed' : m.viirs_status === 'pre_launch' ? 'Pre-launch (VIIRS began 2012)' : `${m.viirs_rate ?? 'Unavailable'} (${m.viirs_days}/${m.days_in_month} days · D=${m.viirs_d?.toLocaleString()} · O=${m.viirs_o?.toLocaleString()} · status=${m.viirs_status})`}`,
      `- **Unit:** ${data.unit}`,
      `- **Source Parquet SHA-256:** \`${data.source_parquet_sha256}\``,
      ``,
    ].join('\n')
    downloadText(`california_evidence_${m.period}.md`, md, 'text/markdown')
  }

  return (
    <div className="wb__tabstack">
      <section className="wb__orientation">
        <h2>California Long Historical Calendar (July 2002 – December 2025)</h2>
        <p>
          Substantiated directly from NASA LP DAAC daily granules (<strong>{data.n_modis_observed_months}</strong> MODIS-observed months from 2002, <strong>{data.n_viirs_observed_months}</strong> VIIRS months from 2012, <strong>{data.n_sealed_months}</strong> sealed 2020–2021 months). Answers <em>&ldquo;What can I learn before both satellites existed?&rdquo;</em> without ever stitching sensors blindly.
        </p>
      </section>

      <div className="wb__eras wb__eras--6" role="group" aria-label="Filter California 2002–2025 by era">
        {ERA_META.map((e) => (
          <button
            key={e.id}
            type="button"
            className={`wb__era wb__era--${e.cls} ${eraFilter === e.id ? 'is-active' : ''}`}
            aria-pressed={eraFilter === e.id}
            onClick={() => setEraFilter(e.id)}
          >
            <strong>{e.range} · {e.short}</strong>
            <span>{e.id === 'all' ? `${data.n_total_months} months` : `${data.era_counts[e.id] ?? 0} months`}</span>
          </button>
        ))}
      </div>

      <div className="wb__quickbar">
        <span className="wb__quicklabel">{activeEraMeta.range}</span>
        <span className="lab__note" style={{ margin: 0 }}>{activeEraMeta.note}</span>
        <div className="wb__eyetoggle" style={{ marginLeft: 'auto' }} role="group" aria-label="Sensor series">
          <button type="button" className={`wb__eyebtn ${sensorView === 'aqua' ? 'is-modis' : ''}`} aria-pressed={sensorView === 'aqua'} onClick={() => setSensorView('aqua')}>
            Aqua MODIS (2002–2025)
          </button>
          <button type="button" className={`wb__eyebtn ${sensorView === 'viirs' ? 'is-viirs' : ''}`} aria-pressed={sensorView === 'viirs'} onClick={() => setSensorView('viirs')}>
            VIIRS SNPP (2012–2025)
          </button>
        </div>
      </div>

      {/* INTERACTIVE 2002-2025 BAR TIMELINE */}
      <section className="wb__longchart" aria-label="California 2002 to 2025 monthly fire timeline">
        <div className="wb__longbars">
          {visibleMonths.map((m) => {
            const val = sensorView === 'aqua' ? m.aqua_rate : m.viirs_rate
            const st = sensorView === 'aqua' ? m.aqua_status : m.viirs_status
            const hPct = val !== null ? Math.max(5, (val / maxRate) * 100) : 100
            const isSel = selected?.period === m.period
            return (
              <button
                key={m.period}
                type="button"
                className={`wb__lbar wb__lbar--${m.era_id} ${m.sealed ? 'is-sealed' : st === 'partial' ? 'is-partial' : val === null ? 'is-empty' : ''} ${isSel ? 'is-selected' : ''}`}
                title={`${m.label} (${m.era_label}): ${m.sealed ? 'Sealed 2020–2021' : val !== null ? `${val.toFixed(4)} (${st})` : st}`}
                aria-label={`${m.label}, ${m.era_label}`}
                aria-pressed={isSel}
                onClick={() => setSelectedPeriod(m.period)}
              >
                <span style={{ height: `${hPct.toFixed(1)}%` }} />
              </button>
            )
          })}
        </div>
        <div className="wb__longaxis">
          <span>{visibleMonths[0]?.period ?? ''}</span>
          <span>Click any month bar to inspect NASA counts &amp; export evidence</span>
          <span>{visibleMonths[visibleMonths.length - 1]?.period ?? ''}</span>
        </div>
      </section>

      {selected && (
        <section className="wb__detail" aria-label="Selected California historical month">
          <div className="wb__detailhead">
            <h3>California · {selected.label} ({selected.period})</h3>
            <span className="wb__statetext">{selected.era_label}</span>
          </div>
          {selected.sealed ? (
            <p className="wb__bignum"><span className="wb__nodata">Sealed 2020–2021 Holdout (raw values withheld)</span></p>
          ) : (
            <dl className="lab__checks" style={{ marginTop: 8 }}>
              <div>
                <dt>MODIS Aqua (MYD14A1)</dt>
                <dd>
                  {selected.aqua_rate !== null ? <strong>{selected.aqua_rate.toFixed(4)}</strong> : 'Unavailable'} · {selected.aqua_days}/{selected.days_in_month}d ({selected.aqua_status})
                </dd>
              </div>
              <div>
                <dt>VIIRS SNPP (VNP14A1)</dt>
                <dd>
                  {selected.viirs_status === 'pre_launch'
                    ? 'Pre-launch (started 2012)'
                    : `${selected.viirs_rate !== null ? selected.viirs_rate.toFixed(4) : 'Unavailable'} · ${selected.viirs_days}/${selected.days_in_month}d (${selected.viirs_status})`}
                </dd>
              </div>
              <div>
                <dt>Calibrated comparisons</dt>
                <dd>{selected.calibrated_comparisons_available ? 'Available (complete dual-sensor month)' : 'Single-sensor / pre-calibration / partial'}</dd>
              </div>
              <div>
                <dt>Exact Aqua D / O cell-days</dt>
                <dd>{selected.aqua_d?.toLocaleString() ?? '—'} / {selected.aqua_o?.toLocaleString() ?? '—'}</dd>
              </div>
            </dl>
          )}
          <div className="wb__footeractions" style={{ marginTop: 12 }}>
            <button type="button" className="chip" onClick={() => exportMonthMd(selected)}>
              Export {selected.label} evidence (.md)
            </button>
            <button
              type="button"
              className="chip chip--quiet"
              onClick={() => downloadText(`california_evidence_${selected.period}.json`, JSON.stringify(selected, null, 2), 'application/json')}
            >
              Export JSON
            </button>
          </div>
        </section>
      )}
    </div>
  )
}
