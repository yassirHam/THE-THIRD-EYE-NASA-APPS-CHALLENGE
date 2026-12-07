// POST /api/pilot-submit: receives one finished Blind Pilot session and forwards it to the study team.
// Configuration lives in Vercel environment variables (see server/pilotSubmission.mjs and docs/PILOT_COLLECTION.md).
// Nothing identifying is stored: the IP address and user agent are never read or forwarded.
import { MAX_BODY_BYTES, deliver, validateSubmission } from '../server/pilotSubmission.mjs'

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })

export default {
  async fetch(request) {
    if (request.method !== 'POST') return json(405, { ok: false, error: 'use POST' })
    const type = request.headers.get('content-type') ?? ''
    if (!type.includes('application/json')) return json(415, { ok: false, error: 'send JSON' })
    const declared = Number(request.headers.get('content-length') ?? 0)
    if (declared > MAX_BODY_BYTES) return json(413, { ok: false, error: 'too large' })

    let raw
    try {
      raw = await request.text()
    } catch {
      return json(400, { ok: false, error: 'unreadable body' })
    }
    if (raw.length > MAX_BODY_BYTES) return json(413, { ok: false, error: 'too large' })
    let body
    try {
      body = JSON.parse(raw)
    } catch {
      return json(400, { ok: false, error: 'invalid JSON' })
    }

    const checked = validateSubmission(body)
    if (!checked.ok) return json(400, { ok: false, error: checked.error })

    const out = await deliver(process.env, checked.value)
    if (!out.configured) return json(503, { ok: false, error: 'collection is not configured' })
    if (out.failed.length) console.error('pilot-submit partial failure', checked.value.submission_id, out.failed)
    if (!out.delivered.length) return json(502, { ok: false, error: 'could not deliver, please download the CSV' })
    return json(200, { ok: true, submission_id: checked.value.submission_id, delivered: out.delivered.map((d) => d.target) })
  },
}
