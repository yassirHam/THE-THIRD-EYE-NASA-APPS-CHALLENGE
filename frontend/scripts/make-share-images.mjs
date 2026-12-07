// Renders public/og/home.png (1200x630 share card) and the PNG app icons from inline HTML/SVG.
// Run once after changing the design: node scripts/make-share-images.mjs
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const pub = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')
mkdirSync(join(pub, 'og'), { recursive: true })
mkdirSync(join(pub, 'icons'), { recursive: true })

const EYE = (size, bg = true) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}">${bg ? '<rect width="64" height="64" fill="#080B0D"/>' : ''}<path d="M6 32 Q32 8 58 32 Q32 56 6 32 Z" fill="none" stroke="#E5D9BC" stroke-width="3"/><circle cx="32" cy="32" r="10" fill="#E5A43B"/><circle cx="32" cy="32" r="4" fill="#080B0D"/></svg>`

const OG = `<!doctype html><html><head><style>
  html,body{margin:0;width:1200px;height:630px;background:#080b0d;color:#e5d9bc;font-family:Georgia,'Times New Roman',serif}
  .card{position:relative;box-sizing:border-box;width:1200px;height:630px;padding:64px 72px;display:grid;grid-template-columns:1fr 300px;gap:40px;align-items:center;
    background:radial-gradient(circle at 82% 50%,rgba(229,164,59,.18),transparent 46%),#080b0d;border:2px solid rgba(229,217,188,.35)}
  .kicker{font:600 22px/1 'Segoe UI',Arial,sans-serif;letter-spacing:.22em;text-transform:uppercase;color:#e5a43b}
  h1{margin:18px 0 18px;font-size:72px;line-height:1.02;letter-spacing:.06em;text-transform:uppercase;font-weight:600}
  p{margin:0;font:400 30px/1.35 'Segoe UI',Arial,sans-serif;color:#e5d9bc;max-width:30ch}
  .lines{position:absolute;left:72px;right:72px;bottom:56px;height:60px}
  .tag{position:absolute;right:72px;top:64px;font:500 18px 'Segoe UI',Arial,sans-serif;color:rgba(229,217,188,.7)}
</style></head><body><div class="card">
  <div><div class="kicker">NASA MODIS → VIIRS</div><h1>The Third Eye</h1>
  <p>Is that wildfire trend real, or just a satellite switch?</p></div>
  <div>${EYE(300, false)}</div>
  <svg class="lines" viewBox="0 0 1056 60" preserveAspectRatio="none">
    <path d="M0 30 L220 24 L420 34 L528 28" fill="none" stroke="#e5a43b" stroke-width="4"/>
    <path d="M528 46 L700 42 L880 50 L1056 44" fill="none" stroke="#8cc9cc" stroke-width="4"/>
    <line x1="528" y1="4" x2="528" y2="58" stroke="#e5d9bc" stroke-dasharray="4 6"/>
  </svg>
</div></body></html>`

// Falls back to the installed Microsoft Edge when Playwright's own Chromium is not downloaded.
const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'msedge' }))
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
  await page.setContent(OG)
  await page.screenshot({ path: join(pub, 'og', 'home.png') })
  for (const [name, size] of [['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512]]) {
    await page.setViewportSize({ width: size, height: size })
    await page.setContent(`<html><body style="margin:0;background:#080b0d">${EYE(size)}</body></html>`)
    await page.screenshot({ path: join(pub, 'icons', name) })
  }
  console.log('wrote public/og/home.png and public/icons/*.png')
} finally {
  await browser.close()
}
