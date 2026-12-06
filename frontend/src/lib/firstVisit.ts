import { prefersReducedMotion } from './random'

/* The opening Arrival film plays only the very first time a visitor opens the site.
   ?arrival=1 forces replay, ?arrival=0 turns it off, and reduced motion gets the short loader. */
const KEY = 'the-third-eye.arrival.seen'

export function wantsArrival(search: URLSearchParams): boolean {
  const force = search.get('arrival')
  if (force === '1') return true
  if (force === '0' || prefersReducedMotion()) return false
  try {
    return localStorage.getItem(KEY) !== '1'
  } catch {
    return true
  }
}

export function markArrived() {
  try {
    localStorage.setItem(KEY, '1')
  } catch {
    /* private mode: the film may play again next time */
  }
}

/* The 2-minute Science Briefing film plays once the first time a visitor enters Fire Cases or Research Lab.
   ?briefing=0 skips it; ?briefing=1 forces replay. */
const BRIEFING_KEY = 'the-third-eye.science-briefing.seen'

export function wantsScienceBriefing(search: string): boolean {
  const params = new URLSearchParams(search)
  const force = params.get('briefing')
  if (force === '1') return true
  if (force === '0') return false
  try {
    return localStorage.getItem(BRIEFING_KEY) !== '1'
  } catch {
    return false
  }
}

export function markScienceBriefingSeen() {
  try {
    localStorage.setItem(BRIEFING_KEY, '1')
  } catch {
    // ignore storage restrictions
  }
}
