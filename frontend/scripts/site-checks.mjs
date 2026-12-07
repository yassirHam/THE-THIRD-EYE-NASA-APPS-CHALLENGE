// Site checks from the improvement plan (§14): consistency, claim checker, guided journey end screen,
// mobile overflow, 404 page and page heads. Runs against a local server.
// Usage: npm run build && npx vite preview --port 4173   (in another terminal)
//        node scripts/site-checks.mjs [baseUrl]
import { chromium } from 'playwright'

const BASE = process.argv[2] ?? 'http://localhost:4173'
const ROUTES = ['/?arrival=0', '/?mode=story&arrival=0', '/story/third-eye', '/briefing', '/mission?view=case', '/mission?view=results&mode=expert',
  '/mission?view=reproduce&mode=expert', '/lab', '/lab?mode=expert', '/pilot', '/methods']
const FORBIDDEN = [/Professor Oz\b/i, /Prof\. Oz\b/i, /remains pending/i, /22\s*\/\s*24/, /Legacy v1/i, /Pending Colab/i,
  /not shown until (it is|they are) approved/i, /38\s*\/\s*38/, /twice as much fire/i, /41 US cities/i, /41 locally calibrated US/i]

let failures = 0
const fail = (msg) => { failures += 1; console.log(`FAIL ${msg}`) }
const pass = (msg) => console.log(`ok   ${msg}`)

const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'msedge' }))
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
// Skip first-visit films so checks see the page itself.
await ctx.addInitScript(() => {
  try {
    localStorage.setItem('the-third-eye.arrival.seen', '1')
    localStorage.setItem('the-third-eye.science-briefing.seen', '1')
  } catch { /* ignore */ }
})
const page = await ctx.newPage()
const consoleErrors = []
page.on('pageerror', (e) => consoleErrors.push(`${page.url()}: ${e.message}`))

// 1. Consistency: forbidden strings on every route
for (const r of ROUTES) {
  await page.goto(BASE + r, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(3500)
  const text = await page.evaluate(() => document.body.innerText)
  const hits = FORBIDDEN.filter((re) => re.test(text))
  if (hits.length) fail(`${r}: forbidden text ${hits.map(String).join(', ')}`)
  else pass(`${r}: no forbidden text`)
}

// 2. Claim checker always answers
const CLAIMS = [
  ['British Columbia fire activity rose in September 2022.', /supported/i],
  ['BC fires went up in Sept 2022', /supported/i],
  ['Fires in California doubled in June 2025', /not enough evidence/i],
  ['California fire activity increased in August 2020.', /sealed/i],
  ['Morocco fires rose in 2024', /Morocco/i],
  ['hello', /couldn't read/i],
  ['California fires fell in 2018', /outside the evaluated period/i],
  ['California fire activity rose in 2023', /no month/i],
  ['Colombie-Britannique hausse des feux en septembre 2022', /supported/i],
  ['California fire activity decreased in 07/2024', /not enough evidence/i],
]
await page.goto(`${BASE}/mission?view=case&check=1`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('#claim-input', { timeout: 20000 })
for (const [claim, expected] of CLAIMS) {
  await page.fill('#claim-input', claim)
  await page.click('.ms__claimform button[type=submit]')
  await page.waitForTimeout(300)
  const msg = (await page.locator('.ms__notice').first().textContent().catch(() => '')) ?? ''
  if (!msg.trim()) fail(`claim "${claim}": no message`)
  else if (!expected.test(msg)) fail(`claim "${claim}": unexpected message "${msg.trim()}"`)
  else pass(`claim "${claim}" → ${msg.trim().slice(0, 70)}…`)
}

// 3. Guided Fire Cases reaches an end screen (California June 2025 has the 3-day replay)
await page.goto(`${BASE}/mission?view=case&mode=guided&case=GAUL-3218%3A2025-06`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('[data-tour="mission-next"]', { timeout: 20000 })
let finished = false
for (let i = 0; i < 12 && !finished; i += 1) {
  const text = await page.evaluate(() => document.body.innerText)
  if (/Case complete/i.test(text)) { finished = true; break }
  await page.click('[data-tour="mission-next"]')
  await page.waitForTimeout(400)
}
if (finished) pass('guided Fire Cases reaches "Case complete"')
else fail('guided Fire Cases never reaches an end screen')

// 4. Default Fire Case is British Columbia, September 2022
await page.goto(`${BASE}/mission?view=case&mode=guided`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(3000)
if (/British Columbia/.test(await page.evaluate(() => document.body.innerText)) && /September 2022|Sep 2022/.test(await page.evaluate(() => document.body.innerText))) pass('default case is British Columbia, September 2022')
else fail('default case is not British Columbia, September 2022')

// 5. 404 page
await page.goto(`${BASE}/this-does-not-exist`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(1500)
if (/fell through a satellite gap/i.test(await page.evaluate(() => document.body.innerText))) pass('unknown URL shows the 404 page')
else fail('unknown URL does not show the 404 page')

// 6. Blind Pilot: consent gate, empty required fields, full 8-case run, plain case names, send-your-file notice
await page.goto(`${BASE}/pilot`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('#pilot-role', { timeout: 20000 })
const beginBtn = page.locator('button', { hasText: /^Begin/ })
if (await beginBtn.isDisabled()) pass('pilot: Begin is disabled before consent and fields')
else fail('pilot: Begin is enabled before consent')
if ((await page.inputValue('#pilot-years')) === '' && (await page.inputValue('#pilot-role')) === '') pass('pilot: fields start empty')
else fail('pilot: fields are pre-filled')
await page.check('.ms__consent input[type=checkbox]')
await page.selectOption('#pilot-role', { index: 1 })
await page.fill('#pilot-years', '4')
await beginBtn.click()
for (let i = 0; i < 8; i += 1) {
  await page.locator('button', { hasText: 'Insufficient evidence to report a trend' }).click()
  await page.locator('button', { hasText: 'No — do not publish' }).click()
  await page.locator('.ms__pilot-q').nth(2).locator('button').nth(2).click()
  await page.locator('button', { hasText: /Lock decision|Finish & score/ }).click()
  await page.waitForTimeout(150)
}
const skip = page.locator('button', { hasText: 'Skip exercise' })
if (await skip.count()) await skip.click()
await page.waitForTimeout(300)
const done = await page.evaluate(() => document.body.innerText)
if (/Submitted automatically|download the CSV/i.test(done)) pass('pilot: completes 8 cases and shows the send status')
else fail('pilot: did not reach the results screen')
if (/GAUL-\d+:\d{4}-\d{2}/.test(await page.locator('.ms__table').innerText())) fail('pilot: results table shows raw case codes')
else pass('pilot: results table uses plain case names')

// 7. Shareable claim link
await page.goto(`${BASE}/mission?view=case&check=1&claim=${encodeURIComponent('BC fire activity rose in September 2022')}`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(3500)
if (/supported/i.test((await page.locator('.ms__notice').first().textContent().catch(() => '')) ?? '')) pass('claim link answers on load')
else fail('claim link does not answer on load')

// 8. Accessibility: axe, WCAG 2.2 A/AA, no serious or critical violations
const { AxeBuilder } = await import('@axe-core/playwright')
const A11Y_ROUTES = ['/?arrival=0', '/story/two-eyes', '/mission?view=case&mode=guided', '/mission?view=case&mode=expert',
  '/mission?view=results&mode=expert', '/lab?mode=guided', '/lab?mode=expert', '/pilot', '/methods']
for (const r of A11Y_ROUTES) {
  await page.goto(BASE + r, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(3500)
  const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).exclude('.leaflet-container').analyze()
  const bad = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  if (bad.length) fail(`axe ${r}: ${bad.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`).join('; ')}`)
  else pass(`axe ${r}: no serious or critical violations`)
}

// 9. Mobile: no horizontal overflow at 375 px and 390 px
// On a phone, a too-wide page zooms out and innerWidth grows with it, so compare with the device width itself.
const { devices } = await import('playwright')
const MOBILE_ROUTES = [...ROUTES, '/story/two-eyes', '/mission?view=case&mode=expert']
for (const name of ['iPhone SE', 'iPhone 13', 'Pixel 7']) {
  const dev = devices[name]
  const mob = await browser.newContext({ ...dev, defaultBrowserType: undefined })
  await mob.addInitScript(() => { try { localStorage.setItem('the-third-eye.arrival.seen', '1'); localStorage.setItem('the-third-eye.science-briefing.seen', '1') } catch { /* ignore */ } })
  const mp = await mob.newPage()
  for (const r of MOBILE_ROUTES) {
    await mp.goto(BASE + r, { waitUntil: 'domcontentloaded' })
    await mp.waitForTimeout(2500)
    // Also measure the fixed app frame: being position:fixed, it can be too wide without widening the page.
    const { sw, iw } = await mp.evaluate(() => ({ sw: Math.max(document.documentElement.scrollWidth, ...[...document.querySelectorAll('.hud, .hud__stage, .doc')].map((e) => Math.round(e.getBoundingClientRect().width))), iw: window.innerWidth }))
    const W = dev.viewport.width
    if (sw > W + 1 || iw > W + 1) fail(`${name} ${r}: page is ${Math.max(sw, iw)}px wide (device ${W}px)`)
    else pass(`${name} ${r}: fits ${W}px`)
  }
  await mob.close()
}
if (consoleErrors.length) {
  for (const e of consoleErrors) fail(`page error ${e}`)
}
await browser.close()
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed')
process.exit(failures ? 1 : 0)
