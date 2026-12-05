import type { CalendarEntry } from './model'
import { formatValue, hasValue, stateText, cellState, yearOf } from './view'

function eraForYear(y: number): { tag: string; detail: string } {
  if (y <= 2011) return { tag: '2002–2011 · MODIS-only era', detail: 'Before VIIRS launched in 2012. Same-sensor Aqua MODIS history is readable directly; cross-sensor calibration does not apply.' }
  if (y <= 2015) return { tag: '2012–2015 · Early overlap', detail: 'Both MODIS Aqua and Suomi NPP VIIRS flew; outside the 2016–2018 calibration fit window.' }
  if (y <= 2018) return { tag: '2016–2018 · Calibration overlap', detail: 'Fits the regional MODIS↔VIIRS scaling factor (a_H) and Residual AI weights.' }
  if (y === 2019) return { tag: '2019 · Development overlap', detail: 'Previously inspected development year and archived 1-week check pool.' }
  if (y === 2020 || y === 2021) return { tag: '2020–2021 · Sealed holdout', detail: 'Held back from tuning; scored once offline (eval/sealed_2020_2021/).' }
  return { tag: '2022–2025 · Calibrated comparison era', detail: 'Full calibrated verdicts and missing-day coverage gate active.' }
}

function downloadBlob(filename: string, content: string, mime: string) {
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

/** Everything the artifact says about one period, as given. Nothing is recomputed. */
export default function PeriodDetail({ entry, areaName }: { entry: CalendarEntry | undefined; areaName?: string }) {
  if (!entry) {
    return (
      <section className="wb__detail" aria-label="Selected period">
        <h3>Selected period</h3>
        <p className="lab__note">Choose any bar in the chart or cell in the calendar above to read its exact rate, historical era, coverage status, and exportable evidence.</p>
      </section>
    )
  }
  const state = cellState(entry)
  const yr = yearOf(entry)
  const era = eraForYear(yr)

  const exportEvidenceJson = () => {
    const payload = {
      region: areaName ?? 'Selected region',
      period: entry.period,
      label: entry.label,
      sensor: entry.sensor,
      resolution: entry.resolution,
      historical_era: era.tag,
      era_note: era.detail,
      value: entry.value,
      unit: entry.unit,
      coverage_state: state,
      state_text: stateText(entry),
      seasonal_label: entry.unusualLabel ?? null,
      comparison_eligible: entry.comparisonEligible ?? null,
      detail: entry.detail ?? null,
      source: 'NASA LP DAAC MODIS MYD14A1 / VIIRS VNP14A1 (Contract 1.6.0)',
    }
    downloadBlob(`evidence_${(areaName ?? 'region').toLowerCase().replace(/\s+/g, '_')}_${entry.sensor}_${entry.period}.json`, JSON.stringify(payload, null, 2), 'application/json')
  }

  const exportEvidenceMd = () => {
    const md = [
      `# THE THIRD EYE — Period Evidence Record`,
      ``,
      `- **Region:** ${areaName ?? 'Selected region'}`,
      `- **Period:** ${entry.label} (\`${entry.period}\`, ${entry.resolution})`,
      `- **Sensor:** ${entry.sensor}`,
      `- **Historical Era:** ${era.tag} — ${era.detail}`,
      `- **Observed Rate:** ${hasValue(entry) ? `${formatValue(entry.value)} ${entry.unit}` : stateText(entry)}`,
      `- **Coverage / Status:** ${stateText(entry)}`,
      `- **Seasonal Label:** ${entry.unusualLabel ?? 'None'}`,
      `- **Comparison Eligible:** ${entry.comparisonEligible === true ? 'Yes' : entry.comparisonEligible === false ? 'No (shown for reading only)' : 'Not stated'}`,
      ...(entry.detail ? [`- **Notes:** ${entry.detail}`] : []),
      `- **Source:** NASA LP DAAC MODIS/061/MYD14A1 & NASA/VIIRS/002/VNP14A1 (FIRMS points excluded).`,
      ``,
    ].join('\n')
    downloadBlob(`evidence_${(areaName ?? 'region').toLowerCase().replace(/\s+/g, '_')}_${entry.sensor}_${entry.period}.md`, md, 'text/markdown')
  }

  return (
    <section className="wb__detail" aria-label="Selected period" data-state={state}>
      <div className="wb__detailhead">
        <h3>Selected period · {entry.label}</h3>
        <span className="wb__statetext">{stateText(entry)}</span>
      </div>
      <p className="wb__bignum">
        {hasValue(entry)
          ? <>{formatValue(entry.value)} <small>{entry.unit}</small></>
          : <span className="wb__nodata">{state === 'sealed' ? 'Sealed (2020–2021)' : 'No value'}</span>}
      </p>
      <p className="lab__note"><strong>{era.tag}:</strong> {era.detail}</p>
      {entry.detail && <p className="lab__note">{entry.detail}</p>}
      <dl className="lab__checks">
        <div><dt>Seasonal label</dt><dd>{entry.unusualLabel ?? 'No label'}</dd></div>
        {entry.criticalLabel && <div><dt>Week label</dt><dd>{entry.criticalLabel}</dd></div>}
        <div><dt>Used in comparisons</dt><dd>{entry.comparisonEligible === true ? 'Yes' : entry.comparisonEligible === false ? 'No, shown for reading only' : 'Not stated'}</dd></div>
      </dl>
      <div className="wb__footeractions" style={{ marginTop: 10 }}>
        <button type="button" className="chip chip--quiet" onClick={exportEvidenceMd}>Export month evidence (.md)</button>
        <button type="button" className="chip chip--quiet" onClick={exportEvidenceJson}>Export JSON</button>
      </div>
    </section>
  )
}
