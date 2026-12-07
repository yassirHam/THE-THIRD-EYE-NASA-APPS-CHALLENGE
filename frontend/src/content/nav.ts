/** One name per page, in one order. Used by the Home top menu and the bottom SiteNav bar. */
export type SiteCorner = 'home' | 'story-scroll' | 'professor' | 'mission' | 'lab' | 'pilot' | 'briefing' | 'methods'

export interface NavItem {
  id: SiteCorner
  label: string
  to: string
  hint: string
}

export const NAV: NavItem[] = [
  { id: 'home', label: 'Home', to: '/', hint: 'All ways in' },
  { id: 'story-scroll', label: 'Story', to: '/?mode=story', hint: 'Short scroll overview' },
  { id: 'professor', label: 'Professor Orez', to: '/story/third-eye', hint: 'Interactive guide' },
  { id: 'mission', label: 'Fire Cases', to: '/mission?view=case', hint: 'Audit real months' },
  { id: 'lab', label: 'Research Lab', to: '/lab', hint: 'Maps and calendars' },
  { id: 'pilot', label: 'Blind Pilot', to: '/pilot', hint: '8-case decision study' },
  { id: 'briefing', label: 'Science Film', to: '/briefing', hint: '2-minute methods film' },
  { id: 'methods', label: 'Methods', to: '/methods', hint: 'Data, formulas, results, limits' },
]
