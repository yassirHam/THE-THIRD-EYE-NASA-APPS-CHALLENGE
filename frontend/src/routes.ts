import { lazy } from 'react'

// Pages other than Landing ship as separate chunks, so the first visit only downloads the gate.
const loadIntro = () => import('./story/Intro')
const loadScienceBriefing = () => import('./story/ScienceBriefing')
const loadStory = () => import('./story/StoryShell')
const loadMission = () => import('./mission/Mission')
const loadPilot = () => import('./mission/Pilot')
const loadLab = () => import('./pages/Lab')
const loadMethods = () => import('./pages/Methods')
const loadNotFound = () => import('./pages/NotFound')

export const Intro = lazy(loadIntro)
export const ScienceBriefing = lazy(loadScienceBriefing)
export const StoryShell = lazy(loadStory)
export const Mission = lazy(loadMission)
export const Pilot = lazy(loadPilot)
export const Lab = lazy(loadLab)
export const Methods = lazy(loadMethods)
export const NotFound = lazy(loadNotFound)

// Fetch the page chunks in the background, so moving on from the gate does not wait on the network.
export function prefetchRoutes() {
  void loadIntro(); void loadScienceBriefing(); void loadStory(); void loadMission(); void loadPilot(); void loadLab(); void loadMethods()
}
