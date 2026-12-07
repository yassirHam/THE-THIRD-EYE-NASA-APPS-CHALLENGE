import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import SiteHeader from '../components/SiteHeader'
import { FACTS } from '../content/facts'
import { NASA_BRANDING_RULE, SI_USE } from '../lib/credits'
import './methods.css'
import { setPageTitle } from '../content/pageTitles'

const f4 = (v: number) => v.toFixed(4)
const REPO = FACTS.repoUrl

type Row = { method: string; correct: number; of: number; reversals: number; missed: number; unsupported: number; withheld: number; mae: number; note?: string }

const ROWS: Row[] = [
  { method: 'Raw VIIRS handover', ...FACTS.methods.raw },
  { method: 'Single-factor calibration (a_H)', ...FACTS.methods.aH },
  { method: 'Seasonal baseline', ...FACTS.methods.seasonal },
  { method: 'a_H + uncertainty gate', ...FACTS.methods.aHGated, note: 'ablation: Residual AI with the learned residual removed' },
  { method: 'Residual AI + uncertainty gate (The Third Eye)', ...FACTS.methods.residualAI },
]

function downloadCsv(name: string, header: string[], rows: (string | number)[][]) {
  const esc = (v: string | number) => (typeof v === 'string' && /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : String(v))
  const body = [header, ...rows].map((r) => r.map(esc).join(',')).join('\n')
  const url = URL.createObjectURL(new Blob([body + '\n'], { type: 'text/csv' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const BIBTEX = `@software{the_third_eye_2026,
  title  = {The Third Eye: telling real wildfire trends from satellite-switch artifacts},
  author = {{Parallax Zero team}},
  year   = {2026},
  url    = {${REPO}},
  note   = {Benchmark sensor_switch_benchmark.json, sha256 ${FACTS.benchmark.sha256}}
}`

export default function Methods() {
  const { hash } = useLocation()
  const o = FACTS.open
  const s = FACTS.sealed
  const c = FACTS.cities

  useEffect(() => {
    setPageTitle('/methods')
    document.body.classList.add('is-scroll')
    return () => document.body.classList.remove('is-scroll')
  }, [])

  useEffect(() => {
    if (!hash) return
    window.setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView(), 50)
  }, [hash])

  return (
    <div className="doc">
      <SiteHeader active="methods" />
      <main className="doc__main" id="top">
        <p className="doc__kicker">Methods</p>
        <h1 className="doc__title">How The Third Eye decides when a fire trend is real</h1>
        <p className="doc__lead">
          When NASA's fire record moves from MODIS Aqua to VIIRS, charts can jump up or down even when the fires did not change.
          This page lists the data, the formulas, every result (including the ones where our model loses) and the limits.
        </p>

        <nav className="doc__toc" aria-label="On this page">
          {[
            ['judges', 'Judges: 3-minute tour'], ['question', 'Question and unit'], ['data', 'Data'], ['split', 'Time split'],
            ['methods', 'Methods'], ['metrics', 'Metrics'], ['results', 'Results'], ['simpler', 'Where simpler methods win'],
            ['sealed', 'Sealed test'], ['limits', 'Limits'], ['prereg', 'Fixed in advance'], ['reproduce', 'Reproduce'],
            ['cite', 'Cite and license'], ['ai', 'Use of AI'],
          ].map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
        </nav>

        <section id="judges" className="doc__section doc__section--hi">
          <h2>Judges: a 3-minute tour</h2>
          <ol className="doc__tour">
            <li><Link to="/story/two-eyes">Professor Orez, chapter 2</Link>: why two satellites disagree (1 minute).</li>
            <li><Link to="/mission?view=case&check=1&claim=British%20Columbia%20fire%20activity%20rose%20in%20September%202022">Test a headline</Link>: type any sentence about a California or British Columbia month.</li>
            <li><Link to="/mission?view=case&mode=expert&case=GAUL-826%3A2022-09">British Columbia, September 2022</Link>: raw VIIRS calls it flat; Aqua and Residual AI both see a real rise.</li>
            <li><Link to="/mission?view=results&mode=expert">Overall score</Link>: all methods on the same {o.eligible} months.</li>
            <li><Link to="/mission?view=reproduce&mode=expert">Reproduce</Link>: commands and the benchmark hash.</li>
          </ol>
        </section>

        <section id="question" className="doc__section">
          <h2>1. Question and unit</h2>
          <p>
            For a region and a month, did fire activity rise, fall or stay within a small margin, compared with the same month in the
            2016–2018 Aqua baseline? And can that answer survive the switch from MODIS Aqua to VIIRS?
          </p>
          <p className="doc__formula">R = 1000 · ΣD / ΣO</p>
          <ul>
            <li><b>D</b>: land cell-days with a detected fire (1 km grid cells, one per day).</li>
            <li><b>O</b>: land cell-days the satellite saw clearly (not cloud, not missing). Cloudy days are left out, never counted as zero.</li>
            <li><b>Unit</b>: {FACTS.unit}. A value of 0.04 means 4 fire-detecting cells for every 100,000 clear land observations.</li>
            <li><b>Practical margin</b> τ = ±{FACTS.practicalMargin}. A change smaller than τ counts as "within margin" (flat).</li>
            <li><b>Coverage rule</b>: a month is used only when both satellites have a daily file for every day and 100% of the area was processed. Otherwise no trend is published.</li>
          </ul>
        </section>

        <section id="data" className="doc__section">
          <h2>2. Data</h2>
          <ul>
            <li><b>MODIS Aqua</b>: MYD14A1, collection 6.1 (MODIS/061/MYD14A1), 1 km daily, from 2002-07-04. This is the reference scale.</li>
            <li><b>VIIRS Suomi NPP</b>: VNP14A1, collection 2 (NASA/VIIRS/002/VNP14A1), daily on the 1 km sinusoidal grid, 2012-01-19 to 2026-11-02. Suomi NPP data ended on November 2, 2026, so this is now a closed archive.</li>
            <li><b>Source</b>: NASA LP DAAC, extracted with Google Earth Engine and a Colab notebook (<code>notebooks/</code> in the repository).</li>
            <li><b>Regions</b>: California (FAO GAUL level 1, code 3218) and British Columbia (GAUL 826). {FACTS.cases.total} months are scored: {FACTS.cases.california} California + {FACTS.cases.britishColumbia} British Columbia (2019 development and 2022–2025 open).</li>
            <li><b>Cities</b>: {c.total} city boxes ({c.us.total} US, {c.morocco.total} Morocco). {c.calibrated} had enough 2016–2018 overlap fires to calibrate locally ({c.us.calibrated} US + {c.morocco.calibrated} Morocco); {c.rawOnly} stay raw-only ({c.us.rawOnly} US + {c.morocco.rawOnly} Morocco). No factor is copied from one place to another.</li>
            <li><b>FIRMS hotspots</b> are shown only as a separate view. They are points, not cell-days, so they never enter D, O, baselines or verdicts.</li>
          </ul>
        </section>

        <section id="split" className="doc__section">
          <h2>3. Time split</h2>
          <ol className="doc__timeline" aria-label="Time split">
            <li><b>2002–2011</b><span>Aqua only (no VIIRS yet)</span></li>
            <li><b>2012–2019</b><span>Both satellites overlap</span></li>
            <li><b>2016–2018</b><span>Used for fitting (a_H, Residual AI, error scale)</span></li>
            <li><b>2019</b><span>Development (inspected earlier, not used for fitting)</span></li>
            <li className="is-sealed"><b>2020–2021</b><span>Sealed test, run once (recorded {s.recordedOn})</span></li>
            <li><b>2022–2025</b><span>Open evaluation ({o.eligible} complete months)</span></li>
          </ol>
        </section>

        <section id="methods" className="doc__section">
          <h2>4. Methods</h2>
          <h3>Single-factor calibration (a_H)</h3>
          <p className="doc__formula">a_H = R_Aqua / R_VIIRS (pooled over 2016–2018) · R̂ = a_H · R_VIIRS</p>
          <p>One multiplier per region (California a_H ≈ 1.47, British Columbia ≈ 1.55). Raw VIIRS reads lower than Aqua on this grid, so the multiplier is above 1.</p>
          <h3>Seasonal baseline</h3>
          <p>One ratio per calendar month, fitted on the same 2016–2018 overlap.</p>
          <h3>Residual AI</h3>
          <p className="doc__formula">R̂_AI = a_H · R_VIIRS + f(x)</p>
          <p>
            f is a ridge regression that learns what a_H leaves behind. Inputs are only things known at use time: the VIIRS rate, first and
            second seasonal harmonics (alone and multiplied by the VIIRS rate), and the clear-sky usable fraction. The ridge strength is chosen by
            leave-one-year-out cross-validation on 2016–2018 (California λ = 250, British Columbia λ = 100).
          </p>
          <h3>Uncertainty gate</h3>
          <p className="doc__formula">publish a direction only if |Δ| &gt; τ + z·σ   (τ = {FACTS.practicalMargin}, z = 1)</p>
          <p>
            Δ is the estimated change against the baseline. σ is the out-of-fold error scale from the leave-one-year-out fits
            (a_H is recomputed inside each fold), and it grows with the fire rate and with missing coverage. If Δ sits inside the band,
            the answer is "not enough evidence".
          </p>
        </section>

        <section id="metrics" className="doc__section">
          <h2>5. Metrics</h2>
          <dl className="doc__defs">
            <dt>Correct direction</dt><dd>Published rise or fall that matches the Aqua-to-Aqua reference on a month with a real change.</dd>
            <dt>Reversal</dt><dd>Published direction opposite to the reference.</dd>
            <dt>Missed change</dt><dd>A real change the method called flat.</dd>
            <dt>Unsupported claim</dt><dd>A rise or fall published on a month where the reference stayed within the margin.</dd>
            <dt>Withheld</dt><dd>Months where the method stayed silent.</dd>
            <dt>MAE</dt><dd>Mean absolute error of the estimated rate against Aqua, in {FACTS.unit}.</dd>
            <dt>AURC</dt><dd>Area under the risk–coverage curve between 10 and 48 claims. Lower is better.</dd>
          </dl>
        </section>

        <section id="results" className="doc__section">
          <h2>6. Results: open months, {o.period}</h2>
          <p>
            n = {o.eligible} complete months: {o.realTrends} with a real change and {o.withinMargin} within the margin. Every method below sees the same months.
          </p>
          <div className="doc__tablewrap" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)">
            <table className="doc__table">
              <caption className="sr-only">Results for every method on the same open months</caption>
              <thead>
                <tr><th scope="col">Method</th><th scope="col">Correct (of {o.realTrends})</th><th scope="col">Reversals</th><th scope="col">Missed</th><th scope="col">Unsupported (of {o.withinMargin})</th><th scope="col">Withheld</th><th scope="col">MAE, all {o.eligible}</th></tr>
              </thead>
              <tbody>
                {ROWS.map((r) => (
                  <tr key={r.method} className={r.method.includes('The Third Eye') ? 'is-hi' : ''}>
                    <th scope="row">{r.method}{r.note && <small>{r.note}</small>}</th>
                    <td>{r.correct}</td><td>{r.reversals}</td><td>{r.missed}</td><td>{r.unsupported}</td><td>{r.withheld}</td><td>{f4(r.mae)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button
            type="button"
            className="chip chip--quiet"
            onClick={() => downloadCsv('third-eye-open-results.csv', ['method', 'correct', 'of_real_trends', 'reversals', 'missed', 'unsupported', 'withheld', 'mae_all'], ROWS.map((r) => [r.method, r.correct, r.of, r.reversals, r.missed, r.unsupported, r.withheld, r.mae]))}
          >
            Download this table (CSV)
          </button>
          <div className="doc__scorecard">
            <p><b>What we claim:</b> {o.issued} claims issued, {o.wrong} wrong, {o.unsupported} unsupported, {o.withheld} months withheld.</p>
            <p><b>What it costs:</b> {o.withheldRealTrends} of the {o.withheld} withheld months were real trends.</p>
            <p>
              <b>What we don't claim:</b> raw VIIRS gets {FACTS.methods.raw.correct} of {o.realTrends} directions right because it never stays silent, but it also
              misses {FACTS.methods.raw.missed} changes and makes {FACTS.methods.raw.unsupported} unsupported claims. Residual AI has the lowest pooled MAE
              ({f4(FACTS.maeByRegion.residualAI.pooled_72)}), but not everywhere: in California the seasonal baseline is slightly lower
              ({f4(FACTS.maeByRegion.seasonal['GAUL-3218'])} vs {f4(FACTS.maeByRegion.residualAI['GAUL-3218'])}).
            </p>
          </div>
        </section>

        <section id="simpler" className="doc__section">
          <h2>7. Where simpler methods win</h2>
          <ul>
            <li>
              <b>Same months, same coverage.</b> On the {FACTS.coverageMatchedOnAiIssued.n} months where Residual AI publishes, a_H has a slightly lower MAE
              ({f4(FACTS.coverageMatchedOnAiIssued.aH)} vs {f4(FACTS.coverageMatchedOnAiIssued.residualAI)}).
            </li>
            <li>
              <b>Risk and coverage.</b> With zero errors allowed, the gated seasonal baseline and gated raw VIIRS can each publish {FACTS.zeroErrorMaxClaims.seasonal} claims;
              Residual AI publishes {FACTS.zeroErrorMaxClaims.residualAI} and a_H {FACTS.zeroErrorMaxClaims.aHGated}. The best AURC is the seasonal baseline
              ({f4(FACTS.aurc.seasonal)}; Residual AI {f4(FACTS.aurc.residualAI)}).
            </li>
            <li>
              <b>Small city boxes.</b> Across {c.calibrated} calibrated cities, the lowest error comes from raw VIIRS in {c.lowestMaeWinners.raw}, a_H in {c.lowestMaeWinners.aH},
              the seasonal baseline in {c.lowestMaeWinners.seasonal} and Residual AI in {c.lowestMaeWinners.residualAI}. City boxes have few fires, so calibration often adds noise.
            </li>
            <li>
              <b>Choosing which 3 missing days to recover.</b> Over {FACTS.repairSelectors.trials} equal-budget trials, the uncertainty-spread rule did best
              (net gain +{FACTS.repairSelectors.uncertaintySpreadNetGain}); our AI selector (+{FACTS.repairSelectors.aiSelectorNetGain}) tied random choice (+{FACTS.repairSelectors.randomNetGain}).
            </li>
          </ul>
          <p className="doc__takeaway">
            Our reading: use the uncertainty gate everywhere, and use Residual AI only where its local out-of-fold error beats raw VIIRS.
            The value of The Third Eye is knowing when to stay silent, not the regression on its own.
          </p>
        </section>

        <section id="sealed" className="doc__section">
          <h2>8. Sealed test, {s.period}</h2>
          <p>
            The {s.period} months were kept out of every fit and choice, then scored once. The run is recorded in
            <code> eval/sealed_2020_2021/sealed_manifest.json</code> (commit {s.recordCommit}, {s.recordedOn}; case list sha256 <code>{s.casesSha256.slice(0, 12)}…</code>).
          </p>
          <ul>
            <li>n = {s.months} eligible months, {s.realTrends} with a real change.</li>
            <li>Residual AI + gate: {s.residualAI.correct} correct directions, {s.residualAI.reversals} reversals, {s.residualAI.unsupported} unsupported claims. MAE {f4(s.residualAI.mae)}.</li>
            <li>a_H + gate: {s.aHGated.correct} correct directions, {s.aHGated.reversals} reversals, {s.aHGated.unsupported} unsupported. MAE {f4(s.aHGated.mae)}.</li>
            <li>Stage A finite audit: {s.stageAAudit.correct} correct directions but {s.stageAAudit.unsupported} unsupported claims.</li>
          </ul>
          <p>
            Residual AI's rate error is {s.maeImprovementVsAHPct}% lower than a_H on the sealed months. It does not publish more correct directions
            ({s.residualAI.correct} vs {s.aHGated.correct}). The benchmark file was generated on {FACTS.benchmark.generatedAt?.slice(0, 10)}, before this run, so its
            internal status field still reads "{s.benchmarkStatusField}".
          </p>
        </section>

        <section id="limits" className="doc__section">
          <h2>9. Limits</h2>
          <ul>
            <li>Aqua is a reference satellite, not ground truth. Agreement with Aqua shows consistency between sensors, not what burned on the ground.</li>
            <li>The out-of-fold error scale is estimated from three training years; it cannot cover every source of error.</li>
            <li>Aqua's orbit has drifted in recent years, and Suomi NPP data ended on November 2, 2026. NOAA-20 is a separate platform and inherits nothing.</li>
            <li>The sample is small: {o.eligible} open months and {s.months} sealed months in two regions.</li>
            <li>Northern Australia was tested as a transfer pilot: only {FACTS.australia.eligible} of {FACTS.australia.total} months were eligible, below the minimum of {FACTS.australia.required}, so no scores were opened.</li>
            <li>2019 was inspected by an earlier release, so it is reported as development data only.</li>
          </ul>
        </section>

        <section id="prereg" className="doc__section">
          <h2>10. Fixed in advance</h2>
          <ul>
            <li>Practical margin τ = {FACTS.practicalMargin}, gate width z = 1, and the coverage rule (every daily file, 100% processed area).</li>
            <li>The {s.period} sealed window, excluded from fitting, tuning and model choice.</li>
            <li>For the Australia transfer pilot: at least {FACTS.australia.required} eligible months across at least 3 years, 26 complete training weeks per year (<code>benchmark/regional_transfer_protocol.json</code>, pinned to base commit b6f268f).</li>
          </ul>
          <p>The timestamps are the Git commit history. There is no external registration (for example OSF) yet.</p>
        </section>

        <section id="reproduce" className="doc__section">
          <h2>11. Reproduce</h2>
          <pre className="doc__code" tabIndex={0}><code>{`git clone ${REPO}.git
cd THE-THIRD-EYE-NASA-APPS-CHALLENGE
python benchmark/run_benchmark.py --split eligible_paired_2022_2025
python benchmark/run_risk_coverage.py
python benchmark/run_equal_budget_repair.py`}</code></pre>
          <p>
            Check the result against <code>{FACTS.benchmark.file}</code>, sha256 <code className="doc__hash">{FACTS.benchmark.sha256}</code>.
            The same file is served by this site, so the static API is <a href={`/${FACTS.benchmark.file}`}>/{FACTS.benchmark.file}</a>.
          </p>
        </section>

        <section id="cite" className="doc__section">
          <h2>12. Cite and license</h2>
          <p>Code: <a href={REPO}>{REPO.replace('https://', '')}</a>. Code is released under the MIT License (see <code>LICENSE</code>). Derived data and figures: CC BY 4.0. A Zenodo DOI is not minted yet.</p>
          <pre className="doc__code" tabIndex={0}><code>{BIBTEX}</code></pre>
        </section>

        <section id="ai" className="doc__section">
          <h2>13. Use of AI</h2>
          <ul>{SI_USE.map((u) => <li key={u.what}><b>{u.what}:</b> {u.how}</li>)}</ul>
          <p>{NASA_BRANDING_RULE}</p>
          <p>Questions or corrections: open an issue on <a href={`${REPO}/issues`}>GitHub</a>.</p>
        </section>

        <p className="doc__back"><a href="#top">Back to top ↑</a></p>
      </main>
    </div>
  )
}
