// End-to-end check of automatic Blind Pilot collection, with no external services:
// serves dist/, runs the real api/pilot-submit handler, and points it at a fake Google Sheet endpoint.
// Usage: npm run build && node scripts/pilot-e2e.mjs
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import handler from '../api/pilot-submit.mjs'

const dist = join(fileURLToPath(new URL('..', import.meta.url)), 'dist')
const PORT = 4183
const received = []
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.ktx2': 'image/ktx2' }

process.env.PILOT_SHEET_WEBHOOK_URL = `http://localhost:${PORT}/fake-sheet`
process.env.PILOT_SHEET_SECRET = 'test-secret'
delete process.env.RESEND_API_KEY

const server = createServer(async (req, res) => {
  const chunks = []
  for await (const c of req) chunks.push(c)
  const body = Buffer.concat(chunks)
  const url = new URL(req.url, `http://localhost:${PORT}`)
  if (url.pathname === '/fake-sheet') {
    const p = JSON.parse(body.toString())
    const ok = p.secret === 'test-secret'
    const dup = received.some((r) => r.submission_id === p.submission_id)
    if (ok && !dup) received.push(p)
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(ok ? { ok: true, duplicate: dup } : { ok: false }))
    return
  }
  if (url.pathname === '/api/pilot-submit') {
    const r = await handler.fetch(new Request(url, { method: req.method, headers: req.headers, body: req.method === 'POST' ? body : undefined }))
    res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()))
    return
  }
  let file = normalize(join(dist, decodeURIComponent(url.pathname)))
  if (!file.startsWith(dist)) { res.writeHead(403).end(); return }
  try {
    let data
    try { data = await readFile(file) } catch { file = join(dist, url.pathname.replace(/\/$/, '') + '.html'); data = await readFile(file) }
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(data)
  } catch {
    res.writeHead(200, { 'Content-Type': 'text/html' }).end(await readFile(join(dist, 'index.html')))
  }
})
await new Promise((r) => server.listen(PORT, r))

let failed = false
const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'msedge' }))
try {
  const page = await browser.newPage()
  await page.goto(`http://localhost:${PORT}/pilot`)
  await page.waitForSelector('#pilot-role', { timeout: 20000 })
  await page.check('.ms__consent input[type=checkbox]')
  await page.selectOption('#pilot-role', { index: 2 })
  await page.fill('#pilot-years', '6')
  await page.locator('button', { hasText: /^Begin/ }).click()
  for (let i = 0; i < 8; i += 1) {
    await page.locator('button', { hasText: 'Fire activity increased' }).click()
    await page.locator('button', { hasText: 'Yes — approve' }).click()
    await page.locator('.ms__pilot-q').nth(2).locator('button').nth(3).click()
    await page.locator('button', { hasText: /Lock decision|Finish & score/ }).click()
    await page.waitForTimeout(120)
  }
  const ta = page.locator('textarea').first()
  if (await ta.count()) {
    await ta.fill('Fire activity rose, but the satellite switch makes the size uncertain.')
    await page.locator('button', { hasText: 'Submit briefing' }).click()
  }
  await page.waitForSelector('.ms__sendstatus--sent', { timeout: 15000 })
  console.log('ok   page shows "Submitted automatically"')
  // A refresh must not send the session again.
  await page.reload(); await page.waitForTimeout(2500)
} catch (e) {
  failed = true
  console.log('FAIL', e.message)
} finally {
  await browser.close()
  server.close()
}
if (received.length !== 1) { failed = true; console.log(`FAIL fake sheet received ${received.length} sessions (expected 1)`) }
else {
  const s = received[0]
  const ok = s.rows.length === 8 && s.columns.length === s.rows[0].length && s.session.role && s.briefing.text
  console.log(ok ? `ok   sheet got 8 rows, ${s.columns.length} columns, participant ${s.session.participant_id}, briefing text included` : 'FAIL sheet payload incomplete')
  if (!ok) failed = true
}
process.exit(failed ? 1 : 0)
