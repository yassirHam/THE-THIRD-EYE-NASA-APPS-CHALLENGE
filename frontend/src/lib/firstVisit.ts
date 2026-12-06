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
