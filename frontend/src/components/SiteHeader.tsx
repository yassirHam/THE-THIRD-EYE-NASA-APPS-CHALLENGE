import { Link } from 'react-router-dom'
import { NAV, type SiteCorner } from '../content/nav'
import FeedbackLink from './FeedbackLink'

/** Plain document header used by the Methods and 404 pages. Same names and order as the bottom bar. */
export default function SiteHeader({ active }: { active?: SiteCorner }) {
  return (
    <header className="doc__header">
      <Link to="/" className="doc__brand">
        <span translate="no" className="notranslate">The Third Eye</span>
      </Link>
      <nav className="doc__nav" aria-label="Site">
        {NAV.filter((n) => n.id !== 'home').map((n) => (
          <Link key={n.id} to={n.to} aria-current={n.id === active ? 'page' : undefined} title={n.hint}>
            {n.label}
          </Link>
        ))}
        <FeedbackLink className="doc__feedback" />
      </nav>
    </header>
  )
}
