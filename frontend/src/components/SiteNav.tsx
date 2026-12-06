import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { playSfx } from '../lib/sfx'

export type SiteCorner = 'home' | 'story-scroll' | 'professor' | 'briefing' | 'mission' | 'lab' | 'pilot'

interface CornerItem {
  id: SiteCorner
  label: string
  to: string
  shortHint: string
}

const CORNERS: CornerItem[] = [
  { id: 'home', label: 'Home', to: '/', shortHint: 'All modes' },
  { id: 'story-scroll', label: 'Story Intro', to: '/?mode=story', shortHint: 'Scroll overview' },
  { id: 'professor', label: 'Prof. Orez', to: '/story/third-eye', shortHint: 'Interactive guide' },
  { id: 'briefing', label: 'Science Film', to: '/briefing', shortHint: '2-min methods briefing' },
  { id: 'mission', label: 'Fire Cases', to: '/mission?view=case', shortHint: 'Try real months' },
  { id: 'lab', label: 'Research Lab', to: '/lab', shortHint: 'Maps & calendars' },
  { id: 'pilot', label: 'Blind Pilot', to: '/pilot', shortHint: '8-case challenge' },
]

const STORAGE_KEY = 'the-third-eye-visited-corners'

function readVisited(): SiteCorner[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as SiteCorner[]) : []
  } catch {
    return []
  }
}

function markVisited(id: SiteCorner): SiteCorner[] {
  const cur = readVisited()
  if (cur.includes(id)) return cur
  const next = [...cur, id]
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // ignore storage quota errors
  }
  return next
}

function detectCorner(pathname: string, search: string): SiteCorner {
  if (pathname.startsWith('/story/')) return 'professor'
  if (pathname === '/story') return 'story-scroll'
  if (pathname.startsWith('/briefing')) return 'briefing'
  if (pathname.startsWith('/mission')) return 'mission'
  if (pathname.startsWith('/lab')) return 'lab'
  if (pathname.startsWith('/pilot')) return 'pilot'
  const params = new URLSearchParams(search)
  if (params.get('mode') === 'story') return 'story-scroll'
  if (params.get('mode') === 'lab') return 'lab'
  return 'home'
}

export default function SiteNav({ active }: { active?: SiteCorner }) {
  const { pathname, search } = useLocation()
  const current = active ?? detectCorner(pathname, search)
  const visited = markVisited(current)
  const currentItem = CORNERS.find((c) => c.id === current) ?? CORNERS[0]

  useEffect(() => {
    markVisited(current)
  }, [current])

  return (
    <nav className="sitenav" aria-label="Explore every part of the site" data-tour="site-nav">
      <span className="sitenav__here" aria-live="polite">
        <span className="sitenav__dot" aria-hidden="true" />
        <span className="sitenav__here-label">You are in:</span>
        <strong>{currentItem.label}</strong>
      </span>
      <div className="sitenav__links">
        {CORNERS.map((item) => {
          const isCurrent = item.id === current
          const isVisited = !isCurrent && visited.includes(item.id)
          return (
            <Link
              key={item.id}
              to={item.to}
              className={`sitenav__link ${isCurrent ? 'is-current' : ''} ${isVisited ? 'is-visited' : ''}`}
              aria-current={isCurrent ? 'page' : undefined}
              title={item.shortHint}
              onClick={() => playSfx('mode')}
            >
              <span>{item.label}</span>
              {isVisited && <span className="sitenav__check" aria-label="visited">✓</span>}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
