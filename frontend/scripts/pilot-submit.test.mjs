// node --test scripts/pilot-submit.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import handler from '../api/pilot-submit.mjs'
import { deliver, toCsv, validateSubmission } from '../server/pilotSubmission.mjs'

const record = (i, extra = {}) => ({
  trial_index: i, set_id: i <= 4 ? 'set_1' : 'set_2', case_id: `GAUL-826:2022-${String(i).padStart(2, '0')}`, slot_type: 'complete_decisive',
  condition: i <= 4 ? 'calibrated_calendar' : 'the_third_eye', paired_comparison_eligible: true, viirs_days_with_file: 30,
  aqua_days_with_file: 30, days_in_period: 30, chosen_direction: 'increase', approved_publish: true, confidence: 4,
  seconds_elapsed: 12, aqua_reference_direction: 'increase', is_unsupported_claim: false, is_reversal: false,
  is_supported_withheld: false, ...extra,
})
const good = () => ({
  submission_id: '0f8fad5b-d9cb-469f-a165-70867728950e',
  session: {
    participant_id: 'P-7K2QXM', role: 'Other', years_exp: '4', order_group: 'group_a', assignment_method: 'random',
    consent_given: true, benchmark_sha256: '9393004e3e4b3dc478d1fce2b42891b70311f6c9913a2a01a88801a442d95a27',
    protocol_shuffle_seed: 20261203, session_shuffle_seed: 123456,
  },
  records: Array.from({ length: 8 }, (_, i) => record(i + 1)),
  briefing: { case_id: 'GAUL-3218:2024-08', condition: 'the_third_eye', text: 'Two sentences.', evidence: '', allow_anonymous_quote: true },
})

test('accepts a complete session and drops unknown fields', () => {
  const body = good()
  body.session.ip = '1.2.3.4'
  const r = validateSubmission(body)
  assert.equal(r.ok, true)
  assert.equal('ip' in r.value.session, false)
  assert.equal(r.value.records.length, 8)
})

test('rejects missing consent, bad codes and duplicate trials', () => {
  const noConsent = good(); noConsent.session.consent_given = false
  assert.equal(validateSubmission(noConsent).ok, false)
  const badId = good(); badId.session.participant_id = 'P01'
  assert.equal(validateSubmission(badId).ok, false)
  const dup = good(); dup.records[1].trial_index = 1
  assert.equal(validateSubmission(dup).ok, false)
  const badCase = good(); badCase.records[0].case_id = '=HYPERLINK("x")'
  assert.equal(validateSubmission(badCase).ok, false)
})

test('CSV has one row per trial and neutralises formula-like text', () => {
  const v = validateSubmission(good()).value
  v.session.role = '=cmd()'
  const csv = toCsv(v, '2026-12-08T10:00:00.000Z')
  const lines = csv.trim().split('\n')
  assert.equal(lines.length, 9)
  assert.ok(lines[1].includes("'=cmd()"))
})

test('deliver: not configured without env', async () => {
  const out = await deliver({}, validateSubmission(good()).value)
  assert.equal(out.configured, false)
})

test('deliver: sheet and email both receive the session', async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) })
    return new Response(JSON.stringify({ ok: true, id: 'x' }), { status: 200 })
  }
  const env = { PILOT_SHEET_WEBHOOK_URL: 'https://script.example/exec', PILOT_SHEET_SECRET: 's3cret', RESEND_API_KEY: 'k', PILOT_TO_EMAIL: 'team@example.org' }
  const out = await deliver(env, validateSubmission(good()).value, { fetchImpl })
  assert.deepEqual(out.delivered.map((d) => d.target).sort(), ['email', 'sheet'])
  const sheet = calls.find((c) => c.url.startsWith('https://script.example'))
  assert.equal(sheet.body.secret, 's3cret')
  assert.equal(sheet.body.rows.length, 8)
  const mail = calls.find((c) => c.url === 'https://api.resend.com/emails')
  assert.equal(mail.body.attachments.length, 1)
  assert.ok(Buffer.from(mail.body.attachments[0].content, 'base64').toString().startsWith('submission_id,'))
})

test('deliver: one target failing still counts as received', async () => {
  const fetchImpl = async (url) => url.includes('resend')
    ? new Response('nope', { status: 500 })
    : new Response(JSON.stringify({ ok: true }), { status: 200 })
  const env = { PILOT_SHEET_WEBHOOK_URL: 'https://script.example/exec', PILOT_SHEET_SECRET: 's', RESEND_API_KEY: 'k', PILOT_TO_EMAIL: 'a@b.c' }
  const out = await deliver(env, validateSubmission(good()).value, { fetchImpl })
  assert.equal(out.delivered.length, 1)
  assert.equal(out.failed.length, 1)
})

test('handler: 405, 415, 400 and 503 paths', async () => {
  const post = (body, type = 'application/json') => handler.fetch(new Request('https://x/api/pilot-submit', { method: 'POST', headers: { 'Content-Type': type }, body }))
  assert.equal((await handler.fetch(new Request('https://x/api/pilot-submit'))).status, 405)
  assert.equal((await post('a', 'text/plain')).status, 415)
  assert.equal((await post('{bad')).status, 400)
  assert.equal((await post(JSON.stringify({}))).status, 400)
  const saved = { ...process.env }
  delete process.env.PILOT_SHEET_WEBHOOK_URL; delete process.env.RESEND_API_KEY
  assert.equal((await post(JSON.stringify(good()))).status, 503)
  Object.assign(process.env, saved)
})
