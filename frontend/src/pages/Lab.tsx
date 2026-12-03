import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import Hud from '../components/Hud'
import { Name } from '../components/Keep'
import AreaMap from '../lab/AreaMap'
import BurnCalendar from '../lab/BurnCalendar'
import Calendar from '../lab/Calendar'
import Chart from '../lab/Chart'
import Comparison from '../lab/Comparison'
import Composition from '../lab/Composition'
import EvidencePanel from '../lab/EvidencePanel'
import PeriodDetail from '../lab/PeriodDetail'
import { findingVisible } from '../lab/adapter'
import { loadBundle } from '../lab/loader'
import { SENSOR_LABEL, labView as placeholderView, type LabView, type Sensor } from '../lab/model'
import { formatValue, highest, tally, yearOf, yearsOf } from '../lab/view'
import './lab.css'
import './workbench.css'
import './evidence.css'

type LabTab = 'calendar' | 'evidence' | 'limits'

export default function Lab() {
  const [labTab, setLabTab] = useState<LabTab>('calendar')
  const [view, setView] = useState<'month' | 'week'>('month')
  const [areaId, setAreaId] = useState(placeholderView.areas[0]?.id ?? '')
  const [sensor, setSensor] = useState<Sensor>('MODIS')
  const [showTable, setShowTable] = useState(false)
  const [year, setYear] = useState<'all' | number>('all')
  const [period, setPeriod] = useState<string | undefined>()
  const [liveView, setLiveView] = useState<LabView>(placeholderView)
  const [loaded, setLoaded] = useState(false)

  const area = liveView.areas.find((item) => item.id === areaId)
  const series = useMemo(() => area?.entries.filter((entry) => entry.sensor === sensor && entry.resolution === view) ?? [], [area, sensor, view])
  const years = useMemo(() => yearsOf(series), [series])
  const entries = useMemo(() => (year === 'all' ? series : series.filter((entry) => yearOf(entry) === year)), [series, year])
  const counts = useMemo(() => tally(entries), [entries])
  const top = useMemo(() => highest(entries), [entries])
  const selected = entries.find((entry) => entry.period === period)

  useEffect(() => {
    const base = `${import.meta.env.BASE_URL}artifacts/`
    loadBundle(base).then((res) => {
      if (res.areas.length > 0 || (res.evidence?.length ?? 0) > 0) {
        setLiveView(res)
        if (res.areas.length > 0) setAreaId(res.areas[0]?.id ?? '')
      }
    }).catch(() => {}).finally(() => setLoaded(true))
  }, [])

  useEffect(() => { document.title = 'Research Lab - THE THIRD EYE' }, [])
  const pickArea = (id: string) => { setAreaId(id); setPeriod(undefined); setYear('all') }

  return (
    <Hud
      className="lab"
      objective={{ title: 'Research Lab', hint: 'Pick a region. Inspect one satellite at a time.' }}
      top={
        <nav className="ms__tabs" aria-label="Lab sections">
          <button type="button" className="chip" aria-pressed={labTab === 'calendar'} onClick={() => setLabTab('calendar')}>Fire calendar</button>
          <button type="button" className="chip" aria-pressed={labTab === 'evidence'} onClick={() => setLabTab('evidence')}>Stage A evidence</button>
          <button type="button" className="chip" aria-pressed={labTab === 'limits'} onClick={() => setLabTab('limits')}>Limits & FIRMS</button>
        </nav>
      }
      bottom={
        <>
          <Link className="chip" to="/">Home</Link>
          <Link className="chip chip--quiet" to="/mission?view=case">Guided Mission</Link>
          <Link className="chip chip--quiet" to="/pilot">Blind Pilot</Link>
        </>
      }
    >
      <div className="lab__scroll">
        {labTab === 'calendar' && (
          <>
            {liveView.areas.length === 0 ? (
              <section className="lab__empty wb__none" aria-live="polite">
                <h4>{loaded ? 'No area calendars in this bundle yet' : 'Loading the artifact bundle'}</h4>
                <p>{loaded ? 'Monthly and weekly calendars appear here once published for an area.' : 'Reading the published artifacts.'}</p>
              </section>
            ) : (
              <div className="wb">
                {/* CLEAN SINGLE CONTROL BAR */}
                <div className="wb__toolbar lab__controls" role="group" aria-label="Calendar controls">
                  <label>
                    Region
                    <select value={areaId} onChange={(e) => pickArea(e.target.value)} aria-label="Area">
                      {liveView.areas.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                  </label>
                  <label>
                    Satellite
                    <select value={sensor} onChange={(e) => { setSensor(e.target.value as Sensor); setPeriod(undefined) }}>
                      {(Object.keys(SENSOR_LABEL) as Sensor[]).map((s) => <option key={s} value={s}>{SENSOR_LABEL[s]}</option>)}
                    </select>
                  </label>
                  <label>
                    Year
                    <select value={String(year)} disabled={!years.length} onChange={(e) => { setYear(e.target.value === 'all' ? 'all' : Number(e.target.value)); setPeriod(undefined) }}>
                      <option value="all">All years</option>
                      {years.map((y) => <option key={y} value={y}>{y}</option>)}
                    </select>
                  </label>
                  <div className="lab__switch" role="group" aria-label="Resolution">
                    <button type="button" className="chip" aria-pressed={view === 'month'} onClick={() => { setView('month'); setPeriod(undefined) }}>Monthly</button>
                    <button type="button" className="chip" aria-pressed={view === 'week'} onClick={() => { setView('week'); setPeriod(undefined) }}>Weekly</button>
                  </div>
                </div>

                <div className="wb__body">
                  <aside className="wb__side" aria-label="Region map">
                    <AreaMap areas={liveView.areas} selected={areaId} onSelect={pickArea} />
                  </aside>

                  <section className="wb__main" aria-labelledby="calendar-title">
                    <div className="lab__sectionhead">
                      <div>
                        <p className="lab__eyebrow">{area?.name} · {SENSOR_LABEL[sensor]}</p>
                        <h3 id="calendar-title">Fire calendar</h3>
                      </div>
                      <span className="lab__status">Unit: fire cell-days / 1,000 usable</span>
                    </div>

                    {/* CALM 4-METRIC STRIP */}
                    <dl className="wb__kpis" aria-label="Summary counts">
                      <div><dt>Periods shown</dt><dd>{counts.periods}</dd></div>
                      <div><dt>Observed</dt><dd>{counts.observed}</dd></div>
                      <div><dt>Partial / incomplete</dt><dd>{counts.partial}</dd></div>
                      <div><dt>Highest observed</dt><dd>{top ? <>{formatValue(top.value as number)}<small>{top.label}</small></> : 'None'}</dd></div>
                    </dl>

                    <p className="lab__note">Click any bar or calendar cell below to inspect its exact coverage status. 2020–2021 is withheld as the sealed evaluation window (not missing data).</p>

                    <Chart entries={entries} selected={period} onPick={setPeriod} />
                    <BurnCalendar entries={entries} selected={period} onPick={setPeriod} />
                    {selected && <PeriodDetail entry={selected} />}

                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                      <button type="button" className="chip chip--quiet" onClick={() => setShowTable((v) => !v)}>
                        {showTable ? 'Hide data table' : `Show full data table (${entries.length} rows)`}
                      </button>
                      {area?.artifactUrl && <a className="chip chip--quiet" href={area.artifactUrl} download>Download calendar JSON</a>}
                    </div>
                    {showTable && <Calendar entries={entries} />}
                  </section>
                </div>
              </div>
            )}
          </>
        )}

        {labTab === 'evidence' && (
          <div className="wb__lower" style={{ gridTemplateColumns: '1fr' }}>
            <Comparison area={area} />
            <aside className="lab__aside wb__findings" aria-label="Finding summary">
              <section>
                <p className="lab__eyebrow">Finding ({area?.name ?? 'Selected region'})</p>
                {area?.finding && findingVisible(area)
                  ? <><h3>{area.finding.text}</h3><a className="chip chip--quiet" href={area.finding.evidenceUrl}>Open comparison JSON</a></>
                  : <p>Select an evaluated region on the Fire Calendar tab to inspect its comparison.</p>}
              </section>
            </aside>
            {liveView.evidence?.map((item) => item.detail && <EvidencePanel key={item.id} evidence={item.detail} />)}
            <Composition evidence={liveView.evidence ?? []} />
          </div>
        )}

        {labTab === 'limits' && (
          <div style={{ display: 'grid', gap: 16, maxWidth: 860 }}>
            <section className="lab__comparison">
              <div className="lab__sectionhead"><div><p className="lab__eyebrow">Scientific limits</p><h3>What this calendar can and cannot say</h3></div></div>
              <p>{area?.limitation ?? 'Satellite observations measure detected fire cell-days per 1,000 usable land cell-days, not individual fires. Aqua MODIS is a same-sensor satellite reference, not ground truth.'}</p>
              <p className="lab__note">Each calendar uses one satellite at a time. Months missing daily files or full processed coverage are marked partial and excluded from primary paired comparisons. <Name>Suomi NPP</Name> data ended 2 November 2026; NOAA-20 is a separate platform.</p>
            </section>
            <section className="lab__firms">
              <div><p className="lab__eyebrow">Separate perspective</p><h3>NASA FIRMS reported hotspots</h3></div>
              <div>
                <p>1-km grids come from the same active-fire detection algorithms as FIRMS points and add a usable-observation denominator; point hotspots never enter D, O, baselines, calibration factors, or verdicts.</p>
                <a className="chip" href="https://firms.modaps.eosdis.nasa.gov/map/" target="_blank" rel="noreferrer">Open NASA FIRMS map</a>
              </div>
            </section>
          </div>
        )}
      </div>
    </Hud>
  )
}
