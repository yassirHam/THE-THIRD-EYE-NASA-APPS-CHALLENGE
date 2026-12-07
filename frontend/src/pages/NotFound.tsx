import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import SiteHeader from '../components/SiteHeader'
import './methods.css'

/** Real 404 page: unknown URLs no longer bounce silently to the home page (and its intro film). */
export default function NotFound() {
  const { pathname } = useLocation()
  useEffect(() => {
    document.title = 'Page not found — The Third Eye'
    const meta = document.createElement('meta')
    meta.name = 'robots'
    meta.content = 'noindex'
    document.head.appendChild(meta)
    return () => meta.remove()
  }, [])
  return (
    <div className="doc">
      <SiteHeader />
      <main className="notfound">
        <div>
          <svg className="notfound__eye" viewBox="-60 -90 120 180" aria-hidden="true">
            <path d="M0 -84 Q46 0 0 84 Q-46 0 0 -84 Z" fill="none" stroke="#e5a43b" strokeWidth="4" />
            <circle r="16" fill="none" stroke="#e5d9bc" strokeWidth="4" strokeDasharray="6 6" />
          </svg>
          <h1>This page fell through a satellite gap.</h1>
          <p>
            Professor Orez looked everywhere, but <code>{pathname}</code> was never observed. Like a missing satellite day, we will not
            guess what should be here.
          </p>
          <div className="notfound__links">
            {window.history.length > 1 && (
              <button type="button" className="chip" onClick={() => window.history.back()}>← Back</button>
            )}
            <Link className="chip" to="/">Home</Link>
            <Link className="chip chip--quiet" to="/story/third-eye">Professor Orez</Link>
            <Link className="chip chip--quiet" to="/mission?view=case">Fire Cases</Link>
            <Link className="chip chip--quiet" to="/lab">Research Lab</Link>
            <Link className="chip chip--quiet" to="/methods">Methods</Link>
          </div>
        </div>
      </main>
    </div>
  )
}
