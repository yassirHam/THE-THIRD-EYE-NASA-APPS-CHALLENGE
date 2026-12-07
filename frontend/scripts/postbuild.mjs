// After `vite build`: write one HTML file per route with its own <title>, description, canonical and
// Open Graph tags (share scrapers do not run JavaScript), a 404.html, and sitemap.xml.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PAGES, SITE } from './pages.mjs'

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const template = readFileSync(join(dist, 'index.html'), 'utf8')
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

function head({ path, title, description }, { noindex = false } = {}) {
  const url = SITE + (path === '/' ? '/' : path)
  return [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}" />`,
    noindex ? '<meta name="robots" content="noindex" />' : `<link rel="canonical" href="${url}" />`,
    '<meta property="og:type" content="website" />',
    '<meta property="og:site_name" content="The Third Eye" />',
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${SITE}/og/home.png" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta property="og:image:alt" content="The Third Eye: is that wildfire trend real, or just a satellite switch?" />',
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${esc(title)}" />`,
    `<meta name="twitter:description" content="${esc(description)}" />`,
    `<meta name="twitter:image" content="${SITE}/og/home.png" />`,
  ].join('\n    ')
}

const BLOCK = /<!-- page-head -->[\s\S]*?<!-- \/page-head -->/
if (!BLOCK.test(template)) {
  console.error('index.html is missing the <!-- page-head --> block')
  process.exit(1)
}
const render = (page, opts) => template.replace(BLOCK, `<!-- page-head -->\n    ${head(page, opts)}\n    <!-- /page-head -->`)

for (const page of PAGES) {
  const out = join(dist, page.file)
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, render(page))
}
writeFileSync(join(dist, '404.html'), render({ path: '/404', title: 'Page not found — The Third Eye', description: 'This page fell through a satellite gap.' }, { noindex: true }))

const today = new Date().toISOString().slice(0, 10)
const urls = PAGES.map((p) => `  <url><loc>${SITE}${p.path}</loc><lastmod>${today}</lastmod></url>`).join('\n')
writeFileSync(join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`)
console.log(`postbuild: ${PAGES.length} route heads, 404.html, sitemap.xml`)
