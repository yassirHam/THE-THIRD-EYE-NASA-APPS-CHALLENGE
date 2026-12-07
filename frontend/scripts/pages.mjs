// One title, description and share image per route. Read by scripts/postbuild.mjs (static <head> per
// route, sitemap) and kept in step with the in-app document.title calls.
export const SITE = 'https://the-third-eye-redemption.vercel.app'

export const PAGES = [
  { path: '/', file: 'index.html', title: 'The Third Eye — Is that wildfire trend real, or just a satellite switch?',
    description: 'When NASA switches fire satellites (MODIS to VIIRS), fire charts can jump up or down even when fires didn\'t. The Third Eye shows which trends survive, and stays silent when the data can\'t prove it.' },
  { path: '/story', file: 'story.html', title: 'Intro film — The Third Eye',
    description: 'A short film: two NASA satellites watch the same Earth burn and tell different fire stories.' },
  { path: '/story/third-eye', file: 'story/third-eye.html', title: 'Professor Orez — The Third Eye',
    description: 'Learn in a few minutes, with Professor Orez, why switching satellites can fake a fire trend.' },
  { path: '/story/two-eyes', file: 'story/two-eyes.html', title: 'Compare the two eyes — Professor Orez — The Third Eye',
    description: 'Look through MODIS, then VIIRS: the same fires, two different rulers.' },
  { path: '/story/clouds', file: 'story/clouds.html', title: 'Count only what was seen — Professor Orez — The Third Eye',
    description: 'Hidden ground is not zero fire: why cloudy days are left out of the count.' },
  { path: '/story/seam', file: 'story/seam.html', title: 'Find the seam — Professor Orez — The Third Eye',
    description: 'Where one satellite hands off to the next, the chart can jump without any change on the ground.' },
  { path: '/story/verdict', file: 'story/verdict.html', title: 'Read the verdict — Professor Orez — The Third Eye',
    description: 'Five honest answers, including "not enough evidence".' },
  { path: '/briefing', file: 'briefing.html', title: 'Science Film — The Third Eye',
    description: 'A 2-minute narrated film on the method: clear-sky unit, Residual AI, the uncertainty gate and the sealed test.' },
  { path: '/mission', file: 'mission.html', title: 'Fire Cases — The Third Eye',
    description: 'Audit real California and British Columbia fire months: make your call, switch satellites, and test any fire headline.' },
  { path: '/lab', file: 'lab.html', title: 'Research Lab — The Third Eye',
    description: 'Fire calendars from 2002 to 2025, 62 cities in the US and Morocco, and both satellites side by side.' },
  { path: '/pilot', file: 'pilot.html', title: 'Blind Pilot — The Third Eye',
    description: 'An 8-case decision study: would you publish this fire trend?' },
  { path: '/methods', file: 'methods.html', title: 'Methods — The Third Eye',
    description: 'Data, formulas, every result (including where simpler methods win), the sealed test, limits and how to reproduce.' },
]
