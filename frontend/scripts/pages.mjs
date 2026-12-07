import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
// One title, description and share image per route. The same file feeds the app's document.title
// (src/content/pageTitles.ts), so the static <head> and the live tab title always match.
const data = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'content', 'pages.json'), 'utf8'))
export const SITE = data.site
export const PAGES = data.pages