import { useLocation } from 'react-router-dom'
import { FACTS } from '../content/facts'

/** Opens a pre-filled GitHub issue that records the exact page and view the tester was on. */
export default function FeedbackLink({ className = 'sitenav__feedback' }: { className?: string }) {
  const { pathname, search } = useLocation()
  const page = `${FACTS.siteUrl}${pathname}${search}`
  const body = [
    `**Page:** ${page}`,
    `**Benchmark:** ${FACTS.benchmark.sha256.slice(0, 12)}`,
    '',
    '**What happened, or what was unclear?**',
    '',
    '**What did you expect?**',
    '',
    '**Your background (optional):**',
  ].join('\n')
  const href = `${FACTS.repoUrl}/issues/new?labels=tester-feedback&title=${encodeURIComponent(`Feedback: ${pathname}`)}&body=${encodeURIComponent(body)}`
  return (
    <a className={className} href={href} target="_blank" rel="noreferrer" title="Report a problem or an unclear result (opens GitHub)">
      Feedback
    </a>
  )
}
