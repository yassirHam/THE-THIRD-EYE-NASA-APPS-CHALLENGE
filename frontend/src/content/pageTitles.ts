import pages from './pages.json'

/** Tab titles come from the same file as the static <head> (scripts/postbuild.mjs), in one format: "<Page> — The Third Eye". */
export function pageTitle(path: string, fallbackPage?: string): string {
  const hit = pages.pages.find((p) => p.path === path)
  if (hit) return hit.title
  return fallbackPage ? `${fallbackPage} — The Third Eye` : 'The Third Eye'
}

export function setPageTitle(path: string, fallbackPage?: string): void {
  document.title = pageTitle(path, fallbackPage)
}
