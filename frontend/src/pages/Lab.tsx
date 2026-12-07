import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { markScienceBriefingSeen, wantsScienceBriefing } from '../lib/firstVisit'
import Hud from '../components/Hud'
import SiteNav from '../components/SiteNav'
import { Name } from '../components/Keep'
import { ModeSwitch, arrivedFromStory, useExperienceMode } from '../components/OrezGuide'
import SpotlightTour, { type TourStep } from '../components/SpotlightTour'
import AreaMap from '../lab/AreaMap'
import BurnCalendar from '../lab/BurnCalendar'
import Calendar from '../lab/Calendar'
import Chart from '../lab/Chart'
import Comparison from '../lab/Comparison'
import Composition from '../lab/Composition'
import EvidencePanel from '../lab/EvidencePanel'
import GuidedLab, { type LabExperimentId } from '../lab/GuidedLab'
import LongCaliforniaCalendar from '../lab/LongCaliforniaCalendar'
import PeriodDetail from '../lab/PeriodDetail'
import { findingVisible } from '../lab/adapter'
import { loadBundle } from '../lab/loader'
import { SENSOR_LABEL, labView as placeholderView, type LabView, type Sensor } from '../lab/model'
import { cellState, formatValue, highest, tally, yearOf, yearsOf } from '../lab/view'
import './lab.css'
import './workbench.css'
import './evidence.css'

type LabTab = 'calendar' | 'history' | 'evidence' | 'limits'
type GuidePresetId = 'compare-eyes' | 'sealed-window' | 'peak-month' | 'partial-days' | null

export default function Lab() {
  const location = useLocation()

  // The Science Film is optional: a dismissible banner replaces the old forced redirect.
  const [showFilmBanner, setShowFilmBanner] = useState(() => wantsScienceBriefing(location.search) && !arrivedFromStory(location.search))
  const dismissFilmBanner = () => {
    markScienceBriefingSeen()
    setShowFilmBanner(false)
  }
  const [mode, setMode] = useExperienceMode(location.search)
  const [fromStory] = useState(() => arrivedFromStory(location.search))
  const [guideStep, setGuideStep] = useState(1)
  const [guidePaused, setGuidePaused] = useState(false)
  const [experimentId, setExperimentId] = useState<LabExperimentId>('sensor-eye')
  const [tourNonce, setTourNonce] = useState(0)

  const [labTab, setLabTab] = useState<LabTab>('calendar')
  const [historyEra, setHistoryEra] = useState<string>('all')
  const [view, setView] = useState<'month' | 'week'>('month')
  const [areaId, setAreaId] = useState(placeholderView.areas[0]?.id ?? '')
  const [sensor, setSensor] = useState<Sensor>('MODIS')
  const [showTable, setShowTable] = useState(false)
  const [year, setYear] = useState<'all' | number>('all')
  const [period, setPeriod] = useState<string | undefined>()
  const [liveView, setLiveView] = useState<LabView>(placeholderView)
  const [loaded, setLoaded] = useState(false)
  const [activeGuide, setActiveGuide] = useState<GuidePresetId>(null)
  const [showUnitHelp, setShowUnitHelp] = useState(false)

  const area = liveView.areas.find((item) => item.id === areaId)
  const series = useMemo(() => area?.entries.filter((entry) => entry.sensor === sensor && entry.resolution === view) ?? [], [area, sensor, view])
  const years = useMemo(() => yearsOf(series), [series])
  const entries = useMemo(() => (year === 'all' ? series : series.filter((entry) => yearOf(entry) === year)), [series, year])
  const counts = useMemo(() => tally(entries), [entries])
  const top = useMemo(() => highest(entries), [entries])

  // Auto-select the highest observed period if nothing is picked so PeriodDetail starts useful.
  const effectivePeriod = period ?? top?.period
  const selected = entries.find((entry) => entry.period === effectivePeriod)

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

  const pickArea = (id: string) => {
    setAreaId(id)
    setPeriod(undefined)
    setYear('all')
  }

  const switchSensor = (next: Sensor) => {
    setSensor(next)
    setPeriod(undefined)
  }

  const runGuide = (id: Exclude<GuidePresetId, null>) => {
    setActiveGuide(id)
    setView('month')
    setYear('all')
    const currentArea = area ?? liveView.areas[0]
    if (!currentArea) return

    if (id === 'compare-eyes') {
      setSensor('MODIS')
      const modisMonths = currentArea.entries.filter((e) => e.sensor === 'MODIS' && e.resolution === 'month')
      const peak = highest(modisMonths)
      setPeriod(peak?.period)
    } else if (id === 'sealed-window') {
      const sealed = currentArea.entries.find((e) => e.sensor === sensor && e.resolution === 'month' && cellState(e) === 'sealed')
      if (sealed) setPeriod(sealed.period)
      else setPeriod(undefined)
    } else if (id === 'peak-month') {
      const targetSeries = currentArea.entries.filter((e) => e.sensor === sensor && e.resolution === 'month')
      const peak = highest(targetSeries)
      setPeriod(peak?.period)
    } else if (id === 'partial-days') {
      const viirsMonths = currentArea.entries.filter((e) => e.sensor === 'VIIRS' && e.resolution === 'month')
      const partial = viirsMonths.find((e) => e.coverage === 'partial' || cellState(e) === 'partial' || cellState(e) === 'unavailable')
      setSensor('VIIRS')
      setPeriod(partial?.period)
    }
  }

  const guideBanner = useMemo(() => {
    if (!activeGuide) return null
    if (activeGuide === 'compare-eyes') {
      return {
        title: `Comparing the two satellite eyes for ${area?.name ?? 'this region'}`,
        text: sensor === 'MODIS'
          ? 'You are viewing MODIS Aqua (1 km coarse eye). Switch to VIIRS (375 m fine eye) to see how the vertical scale shifts on the exact same land — the reason raw numbers are never plotted together.'
          : 'Now viewing VIIRS (375 m fine eye). Notice the axis ceiling changed relative to MODIS Aqua even though the ground is identical.',
        actionLabel: sensor === 'MODIS' ? 'Switch eye to VIIRS →' : 'Switch back to MODIS Aqua →',
        onAction: () => switchSensor(sensor === 'MODIS' ? 'VIIRS' : 'MODIS'),
      }
    }
    if (activeGuide === 'sealed-window') {
      return {
        title: 'Inspecting the 2020–2021 sealed evaluation window',
        text: 'Hatched bars and "S" cells mark 2020–2021: held back for independent blind evaluation. They are neither zero fire nor missing satellite files.',
        actionLabel: 'Open Stage A evidence →',
        onAction: () => setLabTab('evidence'),
      }
    }
    if (activeGuide === 'peak-month') {
      return {
        title: `Inspecting peak observed month (${top?.label ?? 'selected'})`,
        text: 'The highest-rate period is highlighted in both the bar chart and heatmap. Scroll to Selected Period below to inspect its seasonal label and comparison eligibility.',
        actionLabel: null,
        onAction: null,
      }
    }
    return {
      title: 'Inspecting partial & incomplete satellite coverage',
      text: 'Split cells and dashed bars indicate months where daily satellite files were incomplete. THE THIRD EYE never fills missing days with zero.',
      actionLabel: 'Open missing-days case in Mission →',
      onAction: null,
    }
  }, [activeGuide, area?.name, sensor, top?.label])

  const switchLabTab = (next: LabTab) => {
    setLabTab(next)
    if (next !== 'calendar' && mode === 'guided') {
      setMode('expert')
    }
  }

  const handleModeChange = (next: 'guided' | 'expert') => {
    setMode(next)
    if (next === 'guided') {
      setLabTab('calendar')
    }
  }

  const effectiveMode = labTab !== 'calendar' ? 'expert' : mode

  const labTourSteps: TourStep[] = useMemo(() => {
    if (labTab !== 'calendar') return []
    if (effectiveMode === 'guided') {
      return [
        {
          id: 'lab-mode',
          selector: '[data-tour="lab-mode"]',
          title: 'Guided experiments or Full Lab + Map',
          body: 'Start in Guided to change one variable at a time with Professor Orez, or click Expert for the interactive 62-city Leaflet map and full fire calendars.',
          actionHint: 'Your selected region, satellite, and resolution stay preserved when you switch.',
        },
        {
          id: 'lab-experiments',
          selector: '[data-tour="lab-experiments"]',
          title: 'Pick one controlled experiment',
          body: 'Click here to test switching satellites (MODIS → VIIRS), switching time step (Monthly → Weekly), or comparing California vs. British Columbia.',
        },
        {
          id: 'lab-graph',
          selector: '[data-tour="lab-graph"]',
          title: 'How to read the fire graph',
          body: 'Each vertical bar is one month (or week) of real NASA fire rate: detected fire squares per 1,000 clear, cloud-free squares. Amber = MODIS Aqua (1 km), Teal = VIIRS (375 m), and the white top cap marks the peak period.',
          actionHint: 'Hatched 2020–2021 bars are sealed holdout test years (never zero); dashed stubs mark missing/partial days. Hover any bar to read its exact value.',
        },
        {
          id: 'lab-control',
          selector: '[data-tour="lab-control"]',
          title: 'Flip this live Lab control',
          body: 'Click the highlighted option right here to see Original and Updated graphs side by side on the exact same vertical scale.',
          actionHint: 'Try clicking VIIRS · 375 m directly or press Next →.',
          advanceOnTargetClick: true,
        },
        {
          id: 'lab-next',
          selector: '[data-tour="lab-next"]',
          title: 'Click Next to step forward',
          body: 'Follow this amber Next button at the bottom of the graph to step through the comparison and plain-English takeaway.',
          advanceOnTargetClick: true,
        },
        {
          id: 'lab-sitenav',
          selector: '[data-tour="site-nav"]',
          title: 'Navigate across the entire app',
          body: 'Use this bottom bar anytime to jump between Home, Story Intro, Prof. Orez, Fire Cases, Research Lab, and the 8-case Blind Pilot. Checkmarks track where you have been.',
          actionHint: 'Click "? Tour" in the top bar whenever you want to replay this walkthrough.',
        },
      ]
    }
    return [
      {
        id: 'lab-expert-mode',
        selector: '[data-tour="lab-mode"]',
        title: 'Switch Guided or Expert anytime',
        body: 'You are in Full Lab & Map mode. Switch back to Guided anytime for Professor Orez’s one-variable experiments.',
      },
      {
        id: 'lab-expert-map',
        selector: '[data-tour="lab-map"]',
        title: 'Interactive Global Map & 62 Live Cities',
        body: 'Click California, British Columbia, Northern Australia Top End, or search/click any of the 62 live US & Morocco NASA cities right on the map.',
        actionHint: 'Region Evidence Cards appear below the map with local metrics and an Orez shortcut.',
      },
      {
        id: 'lab-expert-chart',
        selector: '[data-tour="lab-expert-chart"]',
        title: 'How to read the bar graph & burn calendar',
        body: 'Bars and colored grid cells show fire detections per 1,000 clear-sky squares (brighter = higher fire rate). Click any bar or month cell to inspect its exact numbers below.',
        actionHint: 'Hatched "S" cells are the 2020–2021 sealed test years; split/dashed bars are incomplete months (never treated as zero).',
      },
      {
        id: 'lab-expert-controls',
        selector: '[data-tour="lab-expert-controls"]',
        title: 'Switch region, satellite eye, or time step',
        body: 'Compare one satellite eye at a time (MODIS Aqua 1 km vs. VIIRS 375 m), filter by year, or switch between Monthly and Weekly resolution.',
      },
      {
        id: 'lab-expert-sitenav',
        selector: '[data-tour="site-nav"]',
        title: 'Jump anywhere in The Third Eye',
        body: 'Use this bottom bar to move between Home, Story Intro, Prof. Orez, Fire Cases, Research Lab, and Blind Pilot — and click "? Tour" in the top bar anytime to replay.',
      },
    ]
  }, [effectiveMode, labTab])

  return (
    <Hud
      className="lab"
      objective={{
        title: 'Research Lab',
        hint: effectiveMode === 'guided'
          ? 'Change one control at a time with Professor Orez and compare before vs. after.'
          : 'Explore fire calendars, 62 live cities, and satellite limits.',
      }}
      top={
        <div className="orez-topbar">
          <div data-tour="lab-mode">
            <ModeSwitch mode={effectiveMode} onChange={handleModeChange} label="Lab view mode" />
          </div>
          <nav className="ms__tabs" aria-label="Lab sections" data-tour="lab-tabs">
            <button type="button" className="chip" aria-pressed={labTab === 'calendar'} onClick={() => switchLabTab('calendar')}>Fire calendar</button>
            <button type="button" className="chip" aria-pressed={labTab === 'history'} onClick={() => { setHistoryEra('all'); switchLabTab('history') }}>CA 2002–2025 History</button>
            <button type="button" className="chip" aria-pressed={labTab === 'evidence'} onClick={() => switchLabTab('evidence')}>Calibration proof</button>
            <button type="button" className="chip" aria-pressed={labTab === 'limits'} onClick={() => switchLabTab('limits')}>Limits &amp; FIRMS</button>
          </nav>
          {labTourSteps.length > 0 && (
            <button
              type="button"
              className="stour__replaybtn"
              onClick={() => setTourNonce((n) => n + 1)}
              title="Replay interactive walkthrough"
            >
              ? Tour
            </button>
          )}
          <Link
            className="stour__replaybtn"
            to="/briefing?next=lab"
            style={{ textDecoration: 'none' }}
            title="Watch the 2-minute narrated Science Briefing film"
          >
            ▶ Science Film
          </Link>
        </div>
      }
      bottom={<SiteNav active="lab" />}
    >
      <SpotlightTour
        tourKey="lab"
        steps={labTourSteps}
        ready={loaded && liveView.areas.length > 0}
        replayNonce={tourNonce}
      />
      <div className="lab__scroll">
        {showFilmBanner && (
          <aside className="ms__filmbanner" aria-label="Science Film suggestion">
            <p>New here? The 2-minute Science Film explains the satellite switch first.</p>
            <Link className="chip" to="/briefing?next=lab" onClick={() => markScienceBriefingSeen()}>▶ Watch</Link>
            <button type="button" className="chip chip--quiet" onClick={dismissFilmBanner}>Dismiss</button>
          </aside>
        )}
        {labTab === 'calendar' && effectiveMode === 'guided' && (
          liveView.areas.length === 0 ? (
            <section className="lab__empty wb__none" aria-live="polite">
              <h2>{loaded ? 'No area calendars in this bundle yet' : 'Loading the artifact bundle'}</h2>
              <p>{loaded ? 'Monthly and weekly calendars appear here once published for an area.' : 'Reading the published artifacts.'}</p>
            </section>
          ) : (
            <div className="lab__guidedwrap">
              <GuidedLab
                areas={liveView.areas}
                areaId={areaId}
                sensor={sensor}
                view={view}
                fromStory={fromStory}
                experimentId={experimentId}
                onSelectExperiment={setExperimentId}
                step={guideStep}
                onStepChange={setGuideStep}
                paused={guidePaused}
                onTogglePause={() => setGuidePaused((p) => !p)}
                onPickArea={pickArea}
                onSwitchSensor={switchSensor}
                onSwitchView={(v) => { setView(v); setPeriod(undefined) }}
                onOpenFullLab={() => setMode('expert')}
              />
            </div>
          )
        )}

        {labTab === 'calendar' && effectiveMode === 'expert' && (
          <>
            {liveView.areas.length === 0 ? (
              <section className="lab__empty wb__none" aria-live="polite">
                <h2>{loaded ? 'No area calendars in this bundle yet' : 'Loading the artifact bundle'}</h2>
                <p>{loaded ? 'Monthly and weekly calendars appear here once published for an area.' : 'Reading the published artifacts.'}</p>
              </section>
            ) : (
              <div className="wb">
                {/* COMPACT 1-ROW QUICK TOURS (keeps map & calendar above the fold) */}
                <section className="wb__quickbar" aria-label="Quick tours" data-tour="lab-quicktour">
                  <span className="wb__quicklabel">Quick tour:</span>
                  <div className="wb__quickchips" role="group" aria-label="Guided inspection presets">
                    <button type="button" className={`chip ${activeGuide === 'compare-eyes' ? '' : 'chip--quiet'}`} aria-pressed={activeGuide === 'compare-eyes'} onClick={() => runGuide('compare-eyes')}>
                      1. Compare satellites
                    </button>
                    <button type="button" className={`chip ${activeGuide === 'sealed-window' ? '' : 'chip--quiet'}`} aria-pressed={activeGuide === 'sealed-window'} onClick={() => runGuide('sealed-window')}>
                      2. Sealed test years
                    </button>
                    <button type="button" className={`chip ${activeGuide === 'peak-month' ? '' : 'chip--quiet'}`} aria-pressed={activeGuide === 'peak-month'} onClick={() => runGuide('peak-month')}>
                      3. Peak fire month
                    </button>
                    <button type="button" className={`chip ${activeGuide === 'partial-days' ? '' : 'chip--quiet'}`} aria-pressed={activeGuide === 'partial-days'} onClick={() => runGuide('partial-days')}>
                      4. Missing days
                    </button>
                  </div>
                </section>

                {guideBanner && (
                  <div className="wb__guidebanner" role="status">
                    <div>
                      <strong>{guideBanner.title}</strong>
                      <p>{guideBanner.text}</p>
                    </div>
                    <div className="wb__guideactions">
                      {guideBanner.actionLabel && guideBanner.onAction && (
                        <button type="button" className="wb__guidebtn" onClick={guideBanner.onAction}>
                          {guideBanner.actionLabel}
                        </button>
                      )}
                      {activeGuide === 'partial-days' && (
                        <Link className="wb__guidebtn" to="/mission?view=case&case=GAUL-3218:2024-07">
                          Open missing-days audit →
                        </Link>
                      )}
                      <button type="button" className="chip chip--quiet" onClick={() => setActiveGuide(null)}>
                        Dismiss
                      </button>
                    </div>
                  </div>
                )}

                {/* SELF-DOCUMENTING WORKBENCH CONTROL BAR */}
                <div className="wb__toolbar lab__controls" role="group" aria-label="Calendar controls" data-tour="lab-expert-controls">
                  <label>
                    Region (evaluated)
                    <select value={areaId} onChange={(e) => pickArea(e.target.value)} aria-label="Area">
                      {liveView.areas.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                  </label>

                  <div className="wb__ctrlgroup">
                    <span className="wb__ctrllabel">Satellite eye (one at a time)</span>
                    <div className="wb__eyetoggle" role="group" aria-label="Choose satellite sensor">
                      <button
                        type="button"
                        className={`wb__eyebtn ${sensor === 'MODIS' ? 'is-modis' : ''}`}
                        aria-pressed={sensor === 'MODIS'}
                        onClick={() => switchSensor('MODIS')}
                      >
                        MODIS Aqua · 1 km
                      </button>
                      <button
                        type="button"
                        className={`wb__eyebtn ${sensor === 'VIIRS' ? 'is-viirs' : ''}`}
                        aria-pressed={sensor === 'VIIRS'}
                        onClick={() => switchSensor('VIIRS')}
                      >
                        VIIRS · 375 m
                      </button>
                    </div>
                  </div>

                  <label>
                    Year
                    <select value={String(year)} disabled={!years.length} onChange={(e) => { setYear(e.target.value === 'all' ? 'all' : Number(e.target.value)); setPeriod(undefined) }}>
                      <option value="all">All years</option>
                      {years.map((y) => <option key={y} value={y}>{y}</option>)}
                    </select>
                  </label>

                  <div className="wb__ctrlgroup">
                    <span className="wb__ctrllabel">Time step</span>
                    <div className="lab__switch" role="group" aria-label="Resolution">
                      <button type="button" className="chip" aria-pressed={view === 'month'} onClick={() => { setView('month'); setPeriod(undefined) }}>Monthly</button>
                      <button type="button" className="chip" aria-pressed={view === 'week'} onClick={() => { setView('week'); setPeriod(undefined) }}>Weekly</button>
                    </div>
                  </div>
                </div>

                <div className="wb__body">
                  <aside className="wb__side" aria-label="Region and global city map" data-tour="lab-map">
                    <p className="wb__maplead">
                      <strong>Pick a place:</strong> click California, British Columbia, or search any of the 62 cities in the US and Morocco.
                    </p>
                    <AreaMap areas={liveView.areas} selected={areaId} onSelect={pickArea} />
                  </aside>

                  <section className="wb__main" aria-labelledby="calendar-title">
                    <div className="lab__sectionhead">
                      <div>
                        <h2 id="calendar-title" className="wb__h2">
                          {area?.name ?? 'Region'} · {SENSOR_LABEL[sensor]}
                        </h2>
                        <p className="wb__subtitle">
                          Click any bar or calendar cell to inspect that {view === 'month' ? 'month' : 'week'}.
                        </p>
                      </div>
                      <button
                        type="button"
                        className="chip chip--quiet"
                        aria-expanded={showUnitHelp}
                        onClick={() => setShowUnitHelp((v) => !v)}
                      >
                        {showUnitHelp ? 'Hide explanation' : 'What do these numbers mean?'}
                      </button>
                    </div>

                    {showUnitHelp && (
                      <div className="wb__unithelp" role="note">
                        <strong>Plain-English unit:</strong> how many squares showed fire out of every 1,000 clear, cloud-free squares the satellite could actually see. Counting only clear sky keeps cloudy weeks from looking like zero fire.
                      </div>
                    )}

                    {/* 2002–2025 HISTORICAL CONTINUITY ERA RIBBON */}
                    <div className="wb__eras" role="group" aria-label="Historical continuity eras (2002–2025)">
                      <button
                        type="button"
                        className="wb__era wb__era--modis"
                        onClick={() => { setHistoryEra('modis_only_2002_2011'); setLabTab('history') }}
                      >
                        <strong>2002–2011 · MODIS-only</strong>
                        <span>114 pre-VIIRS months →</span>
                      </button>
                      <button
                        type="button"
                        className="wb__era wb__era--overlap"
                        onClick={() => { setHistoryEra('calibration_fit_2016_2018'); setLabTab('history') }}
                      >
                        <strong>2012–2019 · Overlap &amp; fit</strong>
                        <span>2016–2018 calibration →</span>
                      </button>
                      <button
                        type="button"
                        className="wb__era wb__era--sealed"
                        onClick={() => runGuide('sealed-window')}
                      >
                        <strong>2020–2021 · Sealed holdout</strong>
                        <span>Scored once offline</span>
                      </button>
                      <button
                        type="button"
                        className="wb__era wb__era--live"
                        onClick={() => { setView('month'); setYear('all'); const live = area?.entries.find((e) => e.sensor === sensor && e.resolution === 'month' && yearOf(e) >= 2022); setPeriod(live?.period) }}
                      >
                        <strong>2022–2025 · Calibrated live</strong>
                        <span>Full verdicts + gate</span>
                      </button>
                    </div>

                    {/* CALM 4-METRIC STRIP */}
                    <dl className="wb__kpis" aria-label="Summary counts">
                      <div><dt>Periods shown</dt><dd>{counts.periods}</dd></div>
                      <div><dt>Observed</dt><dd>{counts.observed}</dd></div>
                      <div><dt>Partial / incomplete</dt><dd>{counts.partial}</dd></div>
                      <div><dt>Highest observed</dt><dd>{top ? <>{formatValue(top.value as number)}<small>{top.label}</small></> : 'None'}</dd></div>
                    </dl>

                    <div data-tour="lab-expert-chart">
                      <Chart entries={entries} selected={effectivePeriod} onPick={setPeriod} />
                      <BurnCalendar entries={entries} selected={effectivePeriod} onPick={setPeriod} />
                    </div>
                    <PeriodDetail entry={selected} areaName={area?.name} />

                    <div className="wb__footeractions">
                      <button type="button" className="chip chip--quiet" onClick={() => setShowTable((v) => !v)}>
                        {showTable ? 'Hide data table' : `Show full data table (${entries.length} rows)`}
                      </button>
                      {area?.artifactUrl && <a className="chip chip--quiet" href={area.artifactUrl} download>Download calendar JSON</a>}
                      <Link className="chip chip--quiet" to="/mission?view=case">Audit handover cases in Mission →</Link>
                    </div>
                    {showTable && <Calendar entries={entries} />}
                  </section>
                </div>
              </div>
            )}
          </>
        )}

        {labTab === 'history' && <LongCaliforniaCalendar initialEra={historyEra} />}

        {labTab === 'evidence' && (
          <div className="wb__tabstack">
            <section className="wb__orientation">
              <h2>Stage A calibration &amp; applicability evidence</h2>
              <p>
                Stage A fits a local scaling factor between MODIS Aqua and VIIRS during their 2016–2018 overlap, then checks whether any trend conclusion would flip across leave-one-year-out sensitivity bounds. Years 2020–2021 remain sealed and excluded.
              </p>
            </section>
            <div className="wb__lower" style={{ gridTemplateColumns: '1fr', marginTop: 0, borderTop: 0, paddingTop: 0 }}>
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
          </div>
        )}

        {labTab === 'limits' && (
          <div className="wb__tabstack wb__limits">
            <section className="wb__orientation">
              <h2>Scientific limits &amp; data boundaries</h2>
              <p>
                Every chart in this workbench enforces strict rules so missing satellite passes, sensor switches, and hotspot feeds cannot manufacture fake fire trends.
              </p>
            </section>

            <div className="wb__limitgrid">
              <section className="wb__limitcard">
                <h3>What the unit measures</h3>
                <p>{area?.limitation ?? 'Satellite observations measure detected fire cell-days per 1,000 usable land cell-days, not individual fires. Aqua MODIS is a same-sensor satellite reference, not ground truth.'}</p>
              </section>
              <section className="wb__limitcard">
                <h3>Coverage &amp; platform boundaries</h3>
                <p>Each calendar uses one satellite at a time. Months missing daily files or full processed coverage are marked partial and excluded from primary paired comparisons. <Name>Suomi NPP</Name> data ended 2 November 2026; NOAA-20 is a separate platform.</p>
              </section>
              <section className="wb__limitcard">
                <h3>Why NASA FIRMS is kept separate</h3>
                <p>1-km grids come from the same active-fire detection algorithms as FIRMS points and add a usable-observation denominator; point hotspots never enter D, O, baselines, calibration factors, or verdicts.</p>
                <a className="chip" href="https://firms.modaps.eosdis.nasa.gov/map/" target="_blank" rel="noreferrer">Open NASA FIRMS map</a>
              </section>
            </div>
          </div>
        )}
      </div>
    </Hud>
  )
}
