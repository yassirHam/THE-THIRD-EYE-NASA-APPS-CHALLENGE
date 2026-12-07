// Blind Pilot submission: validation, CSV building and delivery. Used by api/pilot-submit.mjs.
// Kept outside api/ so Vercel builds one function, and so it can be tested with plain Node.
//
// Delivery targets (each is optional; set them as Vercel environment variables):
//   PILOT_SHEET_WEBHOOK_URL + PILOT_SHEET_SECRET  -> Google Sheets (Apps Script web app), the master table
//   RESEND_API_KEY + PILOT_TO_EMAIL (+ PILOT_FROM_EMAIL) -> email with the CSV attached
// The submission counts as received if at least one configured target accepts it.

export const MAX_BODY_BYTES = 64 * 1024

const ROLES = new Set([
  'GIS / remote sensing analyst',
  'Fire or land-management practitioner',
  'Environmental or earth-science researcher',
  'Graduate student (remote sensing / environment)',
  'Undergraduate student',
  'Other',
])
const DIRECTIONS = new Set(['increase', 'decrease', 'insufficient_evidence'])
const REF_LABELS = new Set(['increase', 'decrease', 'within_margin', 'insufficient_evidence', 'unavailable'])
const CONDITIONS = new Set(['calibrated_calendar', 'the_third_eye'])

export const CSV_COLUMNS = [
  'submission_id', 'received_at_utc', 'participant_id', 'role', 'years_exp', 'order_group', 'assignment_method',
  'consent_given', 'benchmark_sha256', 'protocol_shuffle_seed', 'session_shuffle_seed',
  'trial_index', 'set_id', 'case_id', 'slot_type', 'condition', 'paired_comparison_eligible',
  'viirs_days_with_file', 'aqua_days_with_file', 'days_in_period', 'chosen_direction', 'approved_publish',
  'confidence_1_5', 'seconds_elapsed', 'aqua_reference_direction',
  'is_unsupported_claim', 'is_reversal', 'is_supported_withheld', 'fast_response_under_5s',
]

const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max
const isBool = (v) => typeof v === 'boolean'
const str = (v, max) => typeof v === 'string' && v.length <= max

/** Returns { ok: true, value } with a clean copy, or { ok: false, error }. Unknown fields are dropped. */
export function validateSubmission(body) {
  const fail = (error) => ({ ok: false, error })
  if (!body || typeof body !== 'object') return fail('body must be a JSON object')
  const s = body.session
  if (!s || typeof s !== 'object') return fail('missing session')
  if (!str(body.submission_id, 64) || !/^[0-9a-f-]{16,64}$/i.test(body.submission_id)) return fail('bad submission_id')
  if (!str(s.participant_id, 16) || !/^P-[A-Z2-9]{6}$/.test(s.participant_id)) return fail('bad participant_id')
  if (!ROLES.has(s.role)) return fail('bad role')
  const years = Number(s.years_exp)
  if (!str(String(s.years_exp), 3) || !Number.isInteger(years) || years < 0 || years > 60) return fail('bad years_exp')
  if (s.order_group !== 'group_a' && s.order_group !== 'group_b') return fail('bad order_group')
  if (s.assignment_method !== 'random' && s.assignment_method !== 'researcher_assigned') return fail('bad assignment_method')
  if (s.consent_given !== true) return fail('consent is required')
  if (!str(s.benchmark_sha256, 64) || !/^([0-9a-f]{64})?$/.test(s.benchmark_sha256)) return fail('bad benchmark_sha256')
  if (!isInt(s.protocol_shuffle_seed, 0, 2 ** 32) || !isInt(s.session_shuffle_seed, 0, 2 ** 32)) return fail('bad seeds')

  const recs = body.records
  if (!Array.isArray(recs) || recs.length < 1 || recs.length > 16) return fail('records must hold 1 to 16 trials')
  const records = []
  const seen = new Set()
  for (const r of recs) {
    if (!r || typeof r !== 'object') return fail('bad record')
    if (!isInt(r.trial_index, 1, 16) || seen.has(r.trial_index)) return fail('bad trial_index')
    seen.add(r.trial_index)
    if (r.set_id !== 'set_1' && r.set_id !== 'set_2') return fail('bad set_id')
    if (!str(r.case_id, 24) || !/^GAUL-\d{1,5}:\d{4}-\d{2}$/.test(r.case_id)) return fail('bad case_id')
    if (!str(r.slot_type, 40) || !/^[a-z0-9_]+$/i.test(r.slot_type)) return fail('bad slot_type')
    if (!CONDITIONS.has(r.condition)) return fail('bad condition')
    if (!DIRECTIONS.has(r.chosen_direction)) return fail('bad chosen_direction')
    if (!REF_LABELS.has(r.aqua_reference_direction)) return fail('bad aqua_reference_direction')
    if (!isInt(r.confidence, 1, 5)) return fail('bad confidence')
    if (!isInt(r.seconds_elapsed, 0, 24 * 3600)) return fail('bad seconds_elapsed')
    for (const k of ['viirs_days_with_file', 'aqua_days_with_file', 'days_in_period']) if (!isInt(r[k], 0, 31)) return fail(`bad ${k}`)
    for (const k of ['approved_publish', 'paired_comparison_eligible', 'is_unsupported_claim', 'is_reversal', 'is_supported_withheld']) {
      if (!isBool(r[k])) return fail(`bad ${k}`)
    }
    records.push({
      trial_index: r.trial_index, set_id: r.set_id, case_id: r.case_id, slot_type: r.slot_type, condition: r.condition,
      paired_comparison_eligible: r.paired_comparison_eligible, viirs_days_with_file: r.viirs_days_with_file,
      aqua_days_with_file: r.aqua_days_with_file, days_in_period: r.days_in_period, chosen_direction: r.chosen_direction,
      approved_publish: r.approved_publish, confidence: r.confidence, seconds_elapsed: r.seconds_elapsed,
      aqua_reference_direction: r.aqua_reference_direction, is_unsupported_claim: r.is_unsupported_claim,
      is_reversal: r.is_reversal, is_supported_withheld: r.is_supported_withheld,
    })
  }

  const b = body.briefing ?? {}
  if (b.text !== undefined && !str(b.text, 2000)) return fail('briefing text too long')
  if (b.evidence !== undefined && !str(b.evidence, 2000)) return fail('briefing evidence too long')
  if (b.case_id !== undefined && b.case_id !== null && !(str(b.case_id, 24) && /^GAUL-\d{1,5}:\d{4}-\d{2}$/.test(b.case_id))) return fail('bad briefing case_id')
  if (b.allow_anonymous_quote !== undefined && !isBool(b.allow_anonymous_quote)) return fail('bad allow_anonymous_quote')
  if (b.condition !== undefined && b.condition !== null && !CONDITIONS.has(b.condition)) return fail('bad briefing condition')

  return {
    ok: true,
    value: {
      submission_id: body.submission_id.toLowerCase(),
      session: {
        participant_id: s.participant_id, role: s.role, years_exp: years, order_group: s.order_group,
        assignment_method: s.assignment_method, consent_given: true, benchmark_sha256: s.benchmark_sha256,
        protocol_shuffle_seed: s.protocol_shuffle_seed, session_shuffle_seed: s.session_shuffle_seed,
      },
      records: records.sort((a, c) => a.trial_index - c.trial_index),
      briefing: {
        case_id: b.case_id ?? null,
        condition: b.condition ?? null,
        text: (b.text ?? '').trim(),
        evidence: (b.evidence ?? '').trim(),
        allow_anonymous_quote: b.allow_anonymous_quote === true,
      },
    },
  }
}

/** One row per trial. Built on the server from validated fields only. */
export function toRows(sub, receivedAt) {
  const s = sub.session
  return sub.records.map((r) => [
    sub.submission_id, receivedAt, s.participant_id, s.role, s.years_exp, s.order_group, s.assignment_method,
    s.consent_given, s.benchmark_sha256, s.protocol_shuffle_seed, s.session_shuffle_seed,
    r.trial_index, r.set_id, r.case_id, r.slot_type, r.condition, r.paired_comparison_eligible,
    r.viirs_days_with_file, r.aqua_days_with_file, r.days_in_period, r.chosen_direction, r.approved_publish,
    r.confidence, r.seconds_elapsed, r.aqua_reference_direction,
    r.is_unsupported_claim, r.is_reversal, r.is_supported_withheld, r.seconds_elapsed < 5,
  ])
}

// Cells starting with = + - @ are prefixed so spreadsheets never run them as formulas.
const cell = (v) => {
  let t = String(v)
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
}
export function toCsv(sub, receivedAt) {
  return [CSV_COLUMNS, ...toRows(sub, receivedAt)].map((row) => row.map(cell).join(',')).join('\n') + '\n'
}

async function sendToSheet(env, sub, receivedAt, fetchImpl) {
  const res = await fetchImpl(env.PILOT_SHEET_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      secret: env.PILOT_SHEET_SECRET,
      submission_id: sub.submission_id,
      received_at_utc: receivedAt,
      columns: CSV_COLUMNS,
      rows: toRows(sub, receivedAt),
      session: { ...sub.session, submission_id: sub.submission_id, received_at_utc: receivedAt, n_trials: sub.records.length },
      briefing: sub.briefing,
    }),
    redirect: 'follow',
    signal: AbortSignal.timeout(12000),
  })
  const text = await res.text()
  let parsed = null
  try { parsed = JSON.parse(text) } catch { /* Apps Script error pages are HTML */ }
  if (!res.ok || !parsed || parsed.ok !== true) throw new Error(`sheet rejected the submission (HTTP ${res.status})`)
  return parsed.duplicate === true ? 'duplicate' : 'stored'
}

async function sendEmail(env, sub, receivedAt, fetchImpl) {
  const csv = toCsv(sub, receivedAt)
  const s = sub.session
  const lines = [
    `New Blind Pilot session ${s.participant_id} (${sub.records.length} trials).`,
    `Role: ${s.role} · ${s.years_exp} years · ${s.order_group} (${s.assignment_method})`,
    `Submission ID: ${sub.submission_id} · received ${receivedAt}`,
  ]
  if (sub.briefing.text) {
    lines.push('', `Briefing exercise (${sub.briefing.case_id ?? 'no case'}, quote allowed: ${sub.briefing.allow_anonymous_quote ? 'yes' : 'no'}):`, sub.briefing.text)
    if (sub.briefing.evidence) lines.push('', 'Evidence cited:', sub.briefing.evidence)
  }
  const res = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.PILOT_FROM_EMAIL || 'The Third Eye Pilot <onboarding@resend.dev>',
      to: env.PILOT_TO_EMAIL.split(',').map((x) => x.trim()).filter(Boolean),
      subject: `Blind Pilot ${s.participant_id} · ${sub.records.length} trials`,
      text: lines.join('\n'),
      attachments: [{ filename: `pilot_${s.participant_id}_${sub.submission_id.slice(0, 8)}.csv`, content: Buffer.from(csv, 'utf8').toString('base64') }],
    }),
    signal: AbortSignal.timeout(12000),
  })
  if (!res.ok) throw new Error(`email provider rejected the submission (HTTP ${res.status})`)
  return 'emailed'
}

/** Sends to every configured target. Never throws; returns what happened for the response and logs. */
export async function deliver(env, sub, { now = new Date(), fetchImpl = fetch } = {}) {
  const receivedAt = now.toISOString()
  const targets = []
  if (env.PILOT_SHEET_WEBHOOK_URL && env.PILOT_SHEET_SECRET) targets.push(['sheet', sendToSheet])
  if (env.RESEND_API_KEY && env.PILOT_TO_EMAIL) targets.push(['email', sendEmail])
  if (!targets.length) return { configured: false, delivered: [], failed: [] }
  const results = await Promise.allSettled(targets.map(([, fn]) => fn(env, sub, receivedAt, fetchImpl)))
  const delivered = []
  const failed = []
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') delivered.push({ target: targets[i][0], result: r.value })
    else failed.push({ target: targets[i][0], error: String(r.reason?.message ?? r.reason) })
  })
  return { configured: true, delivered, failed }
}
