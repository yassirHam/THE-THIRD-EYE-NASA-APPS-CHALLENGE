import { useState } from 'react'
import type { EqualBudgetRepairArtifact, EqualBudgetReplayExample, RiskCoverageArtifact } from './benchmarkLoader'

const VERDICT_LABEL: Record<string, string> = {
  increase: 'Fire rose (increase)',
  decrease: 'Fire fell (decrease)',
  within_margin: 'Within margin (flat)',
  insufficient_evidence: 'Not enough proof (withheld)',
}

const MASK_SHORT: Record<string, string> = {
  late_month_9d: 'late outage',
  mid_month_9d: 'mid outage',
  split_jul2024_9d: 'split outage',
}

const SELECTOR_SHORT: Record<string, string> = {
  uncertainty_aware_spread: 'Uncertainty spread (best)',
  ai_evidence_selector: 'AI selector',
  highest_activity_neighbor: 'Highest-activity neighbor',
}

const OUTCOME_LABEL: Record<string, { text: string; cls: string }> = {
  recovered_correct: { text: 'Recovered correct claim', cls: 'ms__tag--ok' },
  kept_correct: { text: 'Kept correct claim', cls: 'ms__tag--ok' },
  lost_correct: { text: 'Lost previously correct claim', cls: 'ms__tag--warn' },
  new_error: { text: 'Introduced wrong claim', cls: 'ms__tag--warn' },
  unchanged_withheld: { text: 'Still withheld', cls: '' },
}

const CHOICE_FILTERS = [
  { id: 'all', label: 'All examples' },
  { id: 'helped', label: 'Helped' },
  { id: 'tied', label: 'Tied' },
  { id: 'worse', label: 'Did worse' },
] as const

function choiceResult(replay: EqualBudgetReplayExample) {
  const score = (selector: string) => {
    const verdict = replay.candidate_blocks
      .find((block) => block.selected_by.includes(selector))?.after_reveal.ai_verdict
    if (verdict === undefined) return null
    if (verdict === 'insufficient_evidence') return 0
    return verdict === replay.aqua_reference_direction ? 1 : -1
  }
  const spread = score('uncertainty_aware_spread')
  const activity = score('highest_activity_neighbor')
  if (spread === null || activity === null) return null
  if (spread > activity) return 'helped'
  if (spread < activity) return 'worse'
  return 'tied'
}

const SERIES_STYLE: Record<string, { color: string; dash?: string; short: string }> = {
  residual_ai: { color: '#70d69e', short: 'Residual AI (OOF-gated)' },
  ablation_a_h_gated: { color: '#e5a43b', dash: '5 3', short: 'a_H ablation (same gate)' },
  seasonal_competitor_gated: { color: '#729c9e', dash: '2 3', short: 'Seasonal (same gate)' },
  raw_handover_gated: { color: '#c97b63', dash: '8 4', short: 'Raw handover (margin gate)' },
}

export default function RiskCoverageCard({
  rc,
  eq,
  selectedReplayId: controlledReplayId,
  onSelectReplayId,
  revealedBlockIdx: controlledBlockIdx,
  onRevealBlockIdx,
}: {
  rc: RiskCoverageArtifact | null
  eq: EqualBudgetRepairArtifact | null
  selectedReplayId?: string
  onSelectReplayId?: (id: string) => void
  revealedBlockIdx?: number | null
  onRevealBlockIdx?: (idx: number | null) => void
}) {
  const [localReplayId, setLocalReplayId] = useState<string>('')
  const [localBlockIdx, setLocalBlockIdx] = useState<number | null>(null)
  const [choiceFilter, setChoiceFilter] = useState<(typeof CHOICE_FILTERS)[number]['id']>('all')
  const selectedReplayId = controlledReplayId !== undefined ? controlledReplayId : localReplayId
  const setSelectedReplayId = onSelectReplayId ?? setLocalReplayId
  const revealedBlockIdx = controlledBlockIdx !== undefined ? controlledBlockIdx : localBlockIdx
  const setRevealedBlockIdx = onRevealBlockIdx ?? setLocalBlockIdx

  if (!rc && !eq) return null

  const replays = eq?.replay_examples_2024_2025 ?? []
  const matchingReplays = choiceFilter === 'all' ? replays
    : replays.filter((replay) => choiceResult(replay) === choiceFilter)
  const activeReplay = matchingReplays.find((r) => r.replay_id === selectedReplayId)
    ?? matchingReplays[0] ?? null
  const activeRevealedBlock =
    activeReplay && revealedBlockIdx !== null
      ? activeReplay.candidate_blocks.find((b) => b.block_index === revealedBlockIdx) ?? null
      : null

  const W = 680
  const H = 240
  const padL = 48
  const padR = 20
  const padT = 18
  const padB = 38
  const plotW = W - padL - padR
  const plotH = H - padT - padB

  const maxX = 56
  const maxObservedErr = rc
    ? Math.max(3, ...Object.values(rc.frontiers).flat().map((pt) => pt.incorrect_or_unsupported))
    : 4
  const maxY = Math.max(4, Math.ceil(maxObservedErr))
  const yStep = maxY > 6 ? 2 : 1
  const yTicks: number[] = []
  for (let v = 0; v <= maxY; v += yStep) yTicks.push(v)
  const sx = (k: number) => padL + (Math.min(maxX, Math.max(0, k)) / maxX) * plotW
  const sy = (err: number) => padT + plotH - (Math.min(maxY, Math.max(0, err)) / maxY) * plotH

  const selectorLabels: Record<string, string> = {
    no_extra_check: 'No extra check (masked month only)',
    random_block: 'Random 3-day block (25-seed mean)',
    highest_activity_neighbor: 'Highest-activity neighbor block',
    uncertainty_aware_spread: 'Uncertainty spread (best in benchmark)',
    ai_evidence_selector: 'AI boundary-impact selector',
  }

  return (
    <>
      {rc && (
        <section className="ms__card">
          <h2 className="ms__title">4. Risk–Coverage Frontier: what the AI buys at the same level of caution</h2>
          <p className="ms__sub">
            Sweeping the caution threshold across the <strong>{rc.n_cases} open paired-eligible months</strong> (sealed 2020–2021 untouched). Lower is better: at equal numbers of issued directional claims, compare incorrect/unsupported claims for Residual AI vs. single-factor <code>a_H</code> under the identical error gate.
          </p>

          <div className="ms__rcwrap">
            <svg className="ms__rcsvg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Risk-coverage chart plotting claims issued versus incorrect or unsupported claims">
              {yTicks.map((yv) => (
                <g key={yv}>
                  <line x1={padL} y1={sy(yv)} x2={W - padR} y2={sy(yv)} stroke="rgba(229,217,188,0.12)" />
                  <text x={padL - 8} y={sy(yv) + 4} textAnchor="end" fill="rgba(229,217,188,0.68)" fontSize="11">{yv}</text>
                </g>
              ))}
              {[0, 10, 20, 30, 40, 48, 56].map((xv) => (
                <g key={xv}>
                  <line x1={sx(xv)} y1={padT} x2={sx(xv)} y2={padT + plotH} stroke="rgba(229,217,188,0.08)" />
                  <text x={sx(xv)} y={H - 16} textAnchor="middle" fill="rgba(229,217,188,0.68)" fontSize="11">{xv}</text>
                </g>
              ))}
              <line x1={padL} y1={padT + plotH} x2={W - padR} y2={padT + plotH} stroke="rgba(229,217,188,0.45)" />
              <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="rgba(229,217,188,0.45)" />
              <text x={padL + plotW / 2} y={H - 2} textAnchor="middle" fill="rgba(229,217,188,0.82)" fontSize="11">Directional claims issued (out of 72 months)</text>
              <text x={14} y={padT + plotH / 2} textAnchor="middle" fill="rgba(229,217,188,0.82)" fontSize="11" transform={`rotate(-90 14 ${padT + plotH / 2})`}>Wrong / unsupported</text>

              {Object.entries(rc.frontiers).map(([key, pts]) => {
                const st = SERIES_STYLE[key]
                if (!st || pts.length < 2) return null
                const d = pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${sx(pt.claims_issued).toFixed(1)},${sy(pt.incorrect_or_unsupported).toFixed(1)}`).join(' ')
                return (
                  <path
                    key={key}
                    d={d}
                    fill="none"
                    stroke={st.color}
                    strokeWidth={key === 'residual_ai' ? 2.6 : 1.9}
                    strokeDasharray={st.dash}
                  />
                )
              })}
            </svg>
            <div className="ms__rclegend">
              {Object.entries(SERIES_STYLE).map(([k, st]) => {
                if (!rc.frontiers[k]) return null
                return (
                  <span key={k}>
                    <i style={{ background: st.color }} />
                    {st.short} · max 0-error claims: <strong>{rc.zero_error_max_claims[k]}</strong> (AURC {rc.aurc_10_to_48_claims[k]?.toFixed(4) ?? '—'})
                  </span>
                )
              })}
            </div>
          </div>

          <div className="ms__tablewrap" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)">
            <table className="ms__table">
              <thead>
                <tr>
                  <th>Open 72-month sweep method</th>
                  <th>Max claims at 0 errors</th>
                  <th>AURC (10–48 claims)</th>
                  <th>Honest interpretation</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>Seasonal competitor (OOF-gated)</strong></td>
                  <td className="is-good"><strong>{rc.zero_error_max_claims.seasonal_competitor_gated ?? '—'}</strong></td>
                  <td>{rc.aurc_10_to_48_claims.seasonal_competitor_gated?.toFixed(4) ?? '—'}</td>
                  <td>Strongest simple thresholded competitor on open-sweep zero-error count (degrades on BC continuous MAE)</td>
                </tr>
                <tr>
                  <td><strong>Raw handover (margin-gated)</strong></td>
                  <td className="is-good"><strong>{rc.zero_error_max_claims.raw_handover_gated}</strong></td>
                  <td>{rc.aurc_10_to_48_claims.raw_handover_gated?.toFixed(4) ?? '—'}</td>
                  <td>High threshold reaches 42 clean claims, but raw continuous rate MAE is 2.7× worse (0.02450 vs 0.00909)</td>
                </tr>
                <tr className="is-hi">
                  <td><strong>Residual AI (OOF-gated)</strong></td>
                  <td><strong>{rc.zero_error_max_claims.residual_ai}</strong></td>
                  <td>{rc.aurc_10_to_48_claims.residual_ai?.toFixed(4) ?? '—'}</td>
                  <td>Beats exact <code>a_H</code> ablation (41 vs 40; lower AURC); earns complexity via <strong>−10.3% sealed rate MAE</strong></td>
                </tr>
                <tr>
                  <td><strong>Single-factor a_H (identical OOF gate)</strong></td>
                  <td>{rc.zero_error_max_claims.ablation_a_h_gated}</td>
                  <td>{rc.aurc_10_to_48_claims.ablation_a_h_gated?.toFixed(4) ?? '—'}</td>
                  <td>Exact learned-residual ablation under the identical error gate</td>
                </tr>
              </tbody>
            </table>
          </div>

          <p className="ms__note">{rc.honest_finding}</p>

          {rc.frozen_sealed_2020_2021_citation && (
            <div className="ms__banner" role="note">
              <div>
                <strong>Transparent sealed 2020–2021 one-shot holdout ({rc.frozen_sealed_2020_2021_citation.n_eligible_months} eligible months, frozen — never tuned):</strong>{' '}
                Full Residual AI issued <strong>{rc.frozen_sealed_2020_2021_citation.residual_ai.correct_directional}/31</strong> correct directional calls (<strong>0</strong> unsupported, <strong>0</strong> reversals) and reduced all-46 rate MAE by <strong>−{rc.frozen_sealed_2020_2021_citation.mae_improvement_vs_ablation_pct}%</strong> ({rc.frozen_sealed_2020_2021_citation.residual_ai.all_46_mae.toFixed(5)} vs. {rc.frozen_sealed_2020_2021_citation.ablation_no_residual.all_46_mae.toFixed(5)} for <code>a_H</code>). Removing the learned residual still achieved <strong>{rc.frozen_sealed_2020_2021_citation.ablation_no_residual.correct_directional}/31</strong> correct with 0 unsupported—showing that the <em>coverage + error gate</em> drives safety while the <em>learned residual</em> drives continuous rate accuracy.
              </div>
            </div>
          )}
        </section>
      )}

      {eq && (
        <section className="ms__card">
          <h2 className="ms__title">5. Equal-Budget Experiment: &ldquo;One Extra Look at the Archive&rdquo;</h2>
          <p className="ms__sub">
            Start from complete months on <strong>previously examined 2022–2025 open years</strong> (NOT an independent sealed holdout—sealed status belongs strictly to <code>2020–2021</code>), hide 9 days using realistic outage patterns, and give every method the <strong>exact same budget (1 archived 3-day block)</strong>. The table counts <strong>both recovered and lost correct claims</strong> before vs. after the extra check.
          </p>
          <div className="ms__tablewrap" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)">
            <table className="ms__table">
              <thead>
                <tr>
                  <th>Selector (2024–2025 · {eq.late_split_2024_2025.n_trials} trials)</th>
                  <th>Correct (before → after)</th>
                  <th>Recovered / Lost</th>
                  <th>Errors (before → after)</th>
                  <th>Net gain</th>
                  <th>MAE before → after</th>
                  <th>Pooled 216-trial (before → after · net)</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(selectorLabels).map(([k, label]) => {
                  const t = eq.late_split_2024_2025.selectors[k]
                  const p = eq.pooled_2022_2025.selectors[k]
                  if (!t || !p) return null
                  const isWin = k === eq.recommended_shipped_selector
                  return (
                    <tr key={k} className={isWin ? 'is-hi' : ''}>
                      <td><strong>{label}</strong></td>
                      <td>{t.correct_decisive_before} → <strong>{t.correct_decisive_after}</strong></td>
                      <td>
                        <span className={t.supported_trends_recovered > 0 ? 'is-good' : ''}>+{t.supported_trends_recovered}</span>
                        {' / '}
                        <span className={t.correct_claims_lost > 0 ? 'is-bad' : 'is-good'}>−{t.correct_claims_lost}</span>
                      </td>
                      <td className={t.unsupported_or_wrong_after > t.unsupported_or_wrong_before ? 'is-bad' : 'is-good'}>
                        {t.unsupported_or_wrong_before} → {t.unsupported_or_wrong_after}
                      </td>
                      <td className={t.net_decision_gain > 0 ? 'is-good' : ''}><strong>{t.net_decision_gain >= 0 ? `+${t.net_decision_gain}` : t.net_decision_gain}</strong></td>
                      <td>{t.mae_before.toFixed(5)} → <strong>{t.mae_after.toFixed(5)}</strong> (−{t.mae_reduction_pct}%)</td>
                      <td>{p.correct_decisive_before} → {p.correct_decisive_after} · <strong>{p.net_decision_gain >= 0 ? `+${p.net_decision_gain}` : p.net_decision_gain}</strong> ({p.mae_after.toFixed(5)})</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="ms__note">
            <strong>Best method in our 3-day archive-gap benchmark (previously examined 2022–2025 open years):</strong>{' '}
            Counting both recovered and lost correct claims, simple <code>uncertainty_aware_spread</code> leads outright on both 2024–2025 (47→50 correct, +3/−0, net +3.0, −21.21% MAE) and pooled 2022–2025 (105→111 correct, +8/−2, errors 3→1, net +8.0, −15.32% MAE).{' '}
            <strong>Precise breakdown of 47→50:</strong> all 3 recovered 2024–2025 trials come from <strong>California, September 2025</strong> (across the 3 simulated outages), where <em>any</em> of the 3 blocks recovers the <code>decrease</code> verdict (showing the value of retrieving more observations). <strong>California, June 2025</strong> shows the value of choosing <em>which</em> observations to retrieve: revealing June 16–18 preserves the correct <code>decrease</code> verdict, whereas June 10–12 (chosen by the AI selector and highest-activity rule) causes withdrawal. Independent confirmation requires freezing this rule and testing on previously unexamined months.
          </p>

          {/* INTERACTIVE 3-DAY GAP RECOVERY REPLAY */}
          {replays.length > 0 && (
            <div className="ms__replay" id="replay-3day-gap">
              <div className="ms__headrow">
                <div>
                  <span className="ms__kicker">Interactive 3-Day Gap Replay</span>
                  <h3 className="ms__replay-title">
                    Compare which 3 days each selector retrieves — click any block to reveal
                  </h3>
                </div>
                {activeRevealedBlock && (
                  <button
                    type="button"
                    className="chip chip--quiet"
                    onClick={() => setRevealedBlockIdx(null)}
                  >
                    Reset reveal
                  </button>
                )}
              </div>

              <div>
                <h4 className="ms__replay-filter-title">When did the choice matter?</h4>
                <p className="ms__sub">Compare uncertainty spread with highest visible neighbor activity. A correct direction ranks above withholding, and withholding ranks above a wrong or unsupported claim.</p>
                <div className="ms__btnrow" role="group" aria-label="Filter replay examples by outcome">
                  {CHOICE_FILTERS.map(({ id, label }) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={choiceFilter === id}
                      className={`chip ${choiceFilter === id ? '' : 'chip--quiet'}`}
                      onClick={() => {
                        setChoiceFilter(id)
                        setRevealedBlockIdx(null)
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {!activeReplay && <p className="ms__sub" role="status">No curated 2024–2025 examples match this filter.</p>}
              {activeReplay && <>
              <div className="ms__btnrow" role="group" aria-label="Choose a 2024–2025 masked trial to replay">
                {matchingReplays.map((rp) => {
                  const isAct = rp.replay_id === activeReplay.replay_id
                  return (
                    <button
                      key={rp.replay_id}
                      type="button"
                      aria-pressed={isAct}
                      className={`chip ${isAct ? '' : 'chip--quiet'}`}
                      onClick={() => {
                        setSelectedReplayId(rp.replay_id)
                        setRevealedBlockIdx(null)
                      }}
                    >
                      {rp.region_name} · {rp.period_label} ({MASK_SHORT[rp.mask_id] ?? rp.mask_id})
                    </button>
                  )
                })}
              </div>

              <div className="ms__replay-before">
                <div className="ms__card-meta">
                  <span className="ms__id">{activeReplay.case_id}</span>
                  <span>{activeReplay.region_name} · {activeReplay.period_label}</span>
                  <span>{activeReplay.mask_label}</span>
                </div>
                <dl className="ms__kv" style={{ marginTop: 10 }}>
                  <div>
                    <dt>Initial masked coverage</dt>
                    <dd><strong>{activeReplay.before_masked.visible_days_count}/{activeReplay.days_in_month}</strong> visible days (9 hidden)</dd>
                  </div>
                  <div>
                    <dt>Initial masked VIIRS rate</dt>
                    <dd>{activeReplay.before_masked.viirs_rate.toFixed(4)} ({activeReplay.before_masked.viirs_d.toLocaleString()} / {activeReplay.before_masked.viirs_o.toLocaleString()})</dd>
                  </div>
                  <div>
                    <dt>Residual AI vs. Aqua baseline ({activeReplay.aqua_baseline_rate.toFixed(4)})</dt>
                    <dd>
                      {activeReplay.before_masked.ai_pred_rate.toFixed(4)} (Δ {activeReplay.before_masked.ai_effect_vs_baseline >= 0 ? '+' : ''}{activeReplay.before_masked.ai_effect_vs_baseline.toFixed(4)} vs. gate ±{activeReplay.before_masked.ai_gate_threshold.toFixed(4)})
                    </dd>
                  </div>
                  <div>
                    <dt>Initial masked verdict (before 3-day reveal)</dt>
                    <dd>
                      <strong>{VERDICT_LABEL[activeReplay.before_masked.ai_verdict] ?? activeReplay.before_masked.ai_verdict}</strong>
                    </dd>
                  </div>
                </dl>
              </div>

              <p className="ms__sub" style={{ margin: 0 }}>
                <strong>Step 1 — Pick 1 of the 3 hidden 3-day blocks to reveal:</strong> scores below are computed strictly from visible neighboring days before revealing hidden observations. The highlighted block is the 3-day window chosen by <code>uncertainty_aware_spread</code>.
              </p>

              <div className="ms__replay-blocks">
                {activeReplay.candidate_blocks.map((blk) => {
                  const isWin = blk.block_index === activeReplay.winner_block_index
                  const isPicked = revealedBlockIdx === blk.block_index
                  return (
                    <button
                      key={blk.block_index}
                      type="button"
                      className={`ms__rblock ${isWin ? 'is-winner' : ''} ${isPicked ? 'is-picked' : ''}`}
                      aria-pressed={isPicked}
                      onClick={() => setRevealedBlockIdx(blk.block_index)}
                    >
                      <div className="ms__rblock-head">
                        <strong>{blk.label}</strong>
                        {isWin && <span className="ms__tag ms__tag--ok">Chosen by winner</span>}
                      </div>
                      <span className="ms__rblock-meta">
                        Pre-reveal spread score: <strong>{blk.spread_score.toFixed(4)}</strong>
                      </span>
                      <span className="ms__rblock-meta">
                        Selected by: {blk.selected_by.length > 0 ? blk.selected_by.map((s) => SELECTOR_SHORT[s] ?? s).join(', ') : 'none'}
                      </span>
                      <span className="ms__rblock-cta">
                        {isPicked ? 'Revealed below ↓' : `Reveal ${blk.label} →`}
                      </span>
                    </button>
                  )
                })}
              </div>

              {activeRevealedBlock && (() => {
                const ar = activeRevealedBlock.after_reveal
                const out = OUTCOME_LABEL[ar.outcome_vs_before] ?? { text: ar.outcome_vs_before, cls: '' }
                return (
                  <div className="ms__replay-after" role="region" aria-label="Post-reveal verdict update">
                    <div className="ms__headrow">
                      <strong>
                        Revealed {activeRevealedBlock.label} ({activeRevealedBlock.revealed_viirs_d.toLocaleString()} fire cell-days / {activeRevealedBlock.revealed_viirs_o.toLocaleString()} clear cell-days · VIIRS {activeRevealedBlock.revealed_viirs_rate.toFixed(4)})
                      </strong>
                      <span className={`ms__tag ${out.cls}`}>{out.text}</span>
                    </div>
                    <dl className="ms__kv" style={{ marginTop: 10 }}>
                      <div>
                        <dt>Updated {ar.combined_days_count}-day VIIRS → Residual AI</dt>
                        <dd>{ar.combined_viirs_rate.toFixed(4)} → <strong>{ar.ai_pred_rate.toFixed(4)}</strong></dd>
                      </div>
                      <div>
                        <dt>Updated Δ vs. gate (±{ar.ai_gate_threshold.toFixed(4)})</dt>
                        <dd><strong>{ar.ai_effect_vs_baseline >= 0 ? '+' : ''}{ar.ai_effect_vs_baseline.toFixed(4)}</strong></dd>
                      </div>
                      <div>
                        <dt>Verdict change (before → after)</dt>
                        <dd>
                          {VERDICT_LABEL[activeReplay.before_masked.ai_verdict]} → <strong>{VERDICT_LABEL[ar.ai_verdict]}</strong>
                        </dd>
                      </div>
                      <div>
                        <dt>True full-month Aqua reference &amp; rate error</dt>
                        <dd>
                          <strong>{VERDICT_LABEL[activeReplay.aqua_reference_direction]}</strong> ({activeReplay.aqua_full_target_rate.toFixed(4)}) · |err| {activeReplay.before_masked.abs_error_vs_aqua.toFixed(4)} → <strong>{ar.abs_error_vs_aqua.toFixed(4)}</strong>
                        </dd>
                      </div>
                    </dl>
                  </div>
                )
              })()}
              </>}
            </div>
          )}
        </section>
      )}
    </>
  )
}
