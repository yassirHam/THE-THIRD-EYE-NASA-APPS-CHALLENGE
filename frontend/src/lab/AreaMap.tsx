import type { AreaView } from './model'
import GlobalMap from './GlobalMap'

/** The access states the map and the list distinguish. Raw availability is not a calibration. */
export const ACCESS_TEXT = {
  evaluated: 'Evaluated comparison',
  blocked: 'Comparison blocked',
  raw_only: 'Raw observations only',
  unavailable: 'Unavailable',
  none: 'No data loaded',
} as const

/** Interactive global-to-city map of evaluated regions and uncalibrated global expansion targets. */
export default function AreaMap({
  areas,
  selected,
  onSelect,
  compact = false,
}: {
  areas: AreaView[]
  selected?: string
  onSelect: (id: string) => void
  compact?: boolean
}) {
  return <GlobalMap areas={areas} selected={selected} onSelect={onSelect} compact={compact} />
}
