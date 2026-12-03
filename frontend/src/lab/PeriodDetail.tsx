import type { CalendarEntry } from './model'
import { formatValue, hasValue, stateText, cellState } from './view'

/** Everything the artifact says about one period, as given. Nothing is recomputed. */
export default function PeriodDetail({ entry }: { entry: CalendarEntry | undefined }) {
  if (!entry) {
    return (
      <section className="wb__detail" aria-label="Selected period">
        <h3>Selected period</h3>
        <p className="lab__note">Choose any bar in the chart or cell in the calendar above to read its exact rate, coverage status, and seasonal labels.</p>
      </section>
    )
  }
  const state = cellState(entry)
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
      {entry.detail && <p className="lab__note">{entry.detail}</p>}
      <dl className="lab__checks">
        <div><dt>Seasonal label</dt><dd>{entry.unusualLabel ?? 'No label'}</dd></div>
        {entry.criticalLabel && <div><dt>Week label</dt><dd>{entry.criticalLabel}</dd></div>}
        <div><dt>Used in comparisons</dt><dd>{entry.comparisonEligible === true ? 'Yes' : entry.comparisonEligible === false ? 'No, shown for reading only' : 'Not stated'}</dd></div>
      </dl>
    </section>
  )
}
