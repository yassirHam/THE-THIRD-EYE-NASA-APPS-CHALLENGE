import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { AreaView } from './model'
import { OUTLINES as REGISTERED } from './geo'
import { loadBenchmark, type SensorSwitchBenchmark } from '../mission/benchmarkLoader'
import {
  loadGlobalCities,
  loadRegionalTransferReport,
  type CityMethodKey,
  type GlobalCitiesArtifact,
  type GlobalCityRecord,
  type RegionalTransferReport,
} from './globalCitiesLoader'
import './globalMap.css'

const CITY_METHOD_LABEL: Record<CityMethodKey, string> = {
  raw_handover: 'Raw VIIRS',
  stage_a_point: 'Single-factor a_H',
  seasonal_ratio: 'Seasonal ratio',
  residual_ai: 'Residual AI',
}

export type PlacePreset = {
  id: string
  name: string
  country: string
  lat: number
  lon: number
  zoom: number
  status: 'evaluated' | 'calibrated_local' | 'raw_only' | 'insufficient_overlap' | 'pending_colab'
  regionId?: string
  cityRecord?: GlobalCityRecord
  transferReport?: RegionalTransferReport
  bbox?: [number, number, number, number] // [west, south, east, north]
  note: string
}

const STATIC_GLOBAL_PLACES: PlacePreset[] = [
  // Primary evaluated statewide NASA LP DAAC benchmark regions
  { id: 'ca-state', name: 'California (Statewide)', country: 'USA', lat: 37.2, lon: -119.5, zoom: 6, status: 'evaluated', regionId: 'GAUL-3218', note: 'Primary statewide NASA LP DAAC benchmark (473,731 1 km cells).' },
  { id: 'bc-state', name: 'British Columbia (Province)', country: 'Canada', lat: 54.0, lon: -125.0, zoom: 5, status: 'evaluated', regionId: 'GAUL-826', note: 'Primary province-wide NASA LP DAAC benchmark (1,101,703 1 km cells).' },
  { id: 'bc-kelowna', name: 'Kelowna, BC', country: 'Canada', lat: 49.8880, lon: -119.4960, zoom: 11, status: 'evaluated', regionId: 'GAUL-826', note: 'Inside evaluated British Columbia GAUL-826 footprint.' },
  { id: 'bc-kamloops', name: 'Kamloops, BC', country: 'Canada', lat: 50.6745, lon: -120.3273, zoom: 11, status: 'evaluated', regionId: 'GAUL-826', note: 'Inside evaluated British Columbia GAUL-826 footprint.' },
  // International expansion targets outside the active US+Morocco Colab batch
  { id: 'gr-athens', name: 'Athens / Attica, Greece', country: 'Greece', lat: 37.9838, lon: 23.7275, zoom: 10, status: 'pending_colab', bbox: [22.9, 37.6, 24.1, 38.4], note: 'Eastern Mediterranean wildfire corridor; pending Colab NASA calibration.' },
  { id: 'pt-leiria', name: 'Leiria / Central Portugal', country: 'Portugal', lat: 39.7436, lon: -8.8071, zoom: 9, status: 'pending_colab', bbox: [-9.2, 39.3, -7.8, 40.5], note: 'Iberian pine/eucalyptus belt; pending Colab NASA calibration.' },
  { id: 'au-sydney', name: 'Sydney / New South Wales', country: 'Australia', lat: -33.8688, lon: 151.2093, zoom: 9, status: 'pending_colab', bbox: [149.5, -35.2, 152.0, -32.5], note: 'Southeastern Australia bushfire region; pending Colab NASA calibration.' },
  { id: 'br-para', name: 'Pará / Eastern Amazon', country: 'Brazil', lat: -3.4653, lon: -52.2159, zoom: 7, status: 'pending_colab', bbox: [-56.0, -8.5, -47.0, -1.0], note: 'Tropical deforestation-fire frontier; pending Colab NASA calibration.' },
  { id: 'za-cape', name: 'Cape Town / Western Cape', country: 'South Africa', lat: -33.9249, lon: 18.4241, zoom: 10, status: 'pending_colab', bbox: [18.2, -34.4, 20.0, -33.0], note: 'Fynbos fire regime; pending Colab NASA calibration.' },
  { id: 'ca-alberta', name: 'Fort McMurray / Alberta', country: 'Canada', lat: 56.7267, lon: -111.3790, zoom: 8, status: 'pending_colab', bbox: [-115.0, 55.0, -110.0, 58.0], note: 'Boreal forest expansion region; pending Colab NASA calibration.' },
]

function fmtNum(v: number | null | undefined, digits = 4): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  return v.toFixed(digits)
}

type BasemapId = 'satellite' | 'dark' | 'streets'

const BASEMAPS: Record<BasemapId, { label: string; url: string; overlayUrl?: string; attribution: string }> = {
  satellite: {
    label: 'Satellite + Labels',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    overlayUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics',
  },
  dark: {
    label: 'Dark Atlas',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    overlayUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Dark Gray Canvas',
  },
  streets: {
    label: 'Streets',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
  },
}

const ROLE_TEXT = {
  primary_region: 'Primary region',
  backup_region: 'Backup region',
  predeclared_sub_area: 'Sub-area',
} as const

function zoomScaleLabel(z: number): string {
  if (z >= 12) return 'Neighborhood / street'
  if (z >= 9) return 'City / metro'
  if (z >= 6) return 'Regional / state'
  return 'Continental / global'
}

export default function GlobalMap({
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
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const tileGroupRef = useRef<L.LayerGroup | null>(null)
  const polyGroupRef = useRef<L.LayerGroup | null>(null)
  const cityGroupRef = useRef<L.LayerGroup | null>(null)
  const pinGroupRef = useRef<L.LayerGroup | null>(null)

  const [basemap, setBasemap] = useState<BasemapId>('satellite')
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [cursor, setCursor] = useState<{ lat: number; lon: number; zoom: number }>({ lat: 39.5, lon: -98.5, zoom: 4 })
  const [pendingNotice, setPendingNotice] = useState<PlacePreset | null>(null)
  const [globalCities, setGlobalCities] = useState<GlobalCitiesArtifact | null>(null)
  const [selectedCity, setSelectedCity] = useState<GlobalCityRecord | null>(null)
  const [transferReport, setTransferReport] = useState<RegionalTransferReport | null>(null)
  const [selectedTransfer, setSelectedTransfer] = useState<RegionalTransferReport | null>(null)
  const [bench, setBench] = useState<SensorSwitchBenchmark | null>(null)

  useEffect(() => {
    const base = `${import.meta.env.BASE_URL}artifacts/`
    loadGlobalCities(base).then(setGlobalCities)
    loadRegionalTransferReport(base).then(setTransferReport)
    loadBenchmark(base).then(setBench).catch(() => {})
  }, [])

  const byId = useMemo(() => new Map(areas.map((a) => [a.id, a])), [areas])
  const outlines = useMemo(() => REGISTERED.filter((o) => byId.has(o.id)), [byId])

  // Generate the 4-part Region Evidence Card strictly from sensor_switch_benchmark.json
  const regionEvidenceCard = useMemo(() => {
    if (!bench || !selected) return null
    const regionCases = bench.cases.filter(
      (c) => c.region_id === selected && c.split === 'open_applicability_2022_2025',
    )
    if (!regionCases.length) return null
    const eligible = regionCases.filter((c) => c.paired_comparison_eligible)
    const partialCount = regionCases.length - eligible.length
    let correct = 0
    let wrong = 0
    let withheldEligible = 0
    let withheldDecisive = 0
    for (const c of eligible) {
      const ai = c.predictions.residual_ai
      const ref = c.reference_aqua_to_aqua
      if (ai.is_abstention || ai.label === 'insufficient_evidence') {
        withheldEligible += 1
        if (ref.label === 'increase' || ref.label === 'decrease') withheldDecisive += 1
      } else if (ai.label === ref.label && (ref.label === 'increase' || ref.label === 'decrease')) {
        correct += 1
      } else {
        wrong += 1
      }
    }
    const regionName = regionCases[0].region_name
    const regKey = selected === 'GAUL-3218' || selected === 'GAUL-826' ? selected : null
    const rawMae = regKey ? (bench.regional_competitor_comparison?.by_method.raw_handover[regKey] ?? null) : null
    const aiMae = regKey ? (bench.regional_competitor_comparison?.by_method.residual_ai[regKey] ?? null) : null
    const seasMae = regKey ? (bench.regional_competitor_comparison?.by_method.seasonal_ratio[regKey] ?? null) : null
    const defaultCaseId = selected === 'GAUL-3218' ? 'GAUL-3218:2025-06' : 'GAUL-826:2022-09'
    const defaultCaseLabel = selected === 'GAUL-3218' ? 'California, June 2025' : 'British Columbia, September 2022'

    const watchFor =
      selected === 'GAUL-3218'
        ? `${partialCount} of ${regionCases.length} open months had missing satellite days (including July 2024, where 11 missing VIIRS days caused 59.3% of the apparent drop).${seasMae !== null && aiMae !== null && seasMae < aiMae ? ` On California alone, the simple seasonal competitor reached slightly lower rate error (${seasMae.toFixed(4)} vs. ${aiMae.toFixed(4)}).` : ''} MODIS Aqua is a same-sensor satellite reference, not ground-truth burned area.`
        : `${partialCount} of ${regionCases.length} open months had missing satellite days, and ${withheldDecisive} real shifts were held back under the error gate (including November 2022, where single-factor calibration flipped direction). MODIS Aqua is a same-sensor satellite reference, not ground-truth burned area.`

    return {
      regionId: selected,
      regionName,
      nTotal: regionCases.length,
      nEligible: eligible.length,
      partialCount,
      correct,
      wrong,
      withheldEligible,
      rawMae,
      aiMae,
      watchFor,
      defaultCaseId,
      defaultCaseLabel,
    }
  }, [bench, selected])

  const allPlaces = useMemo<PlacePreset[]>(() => {
    const dynamicDone: PlacePreset[] = (globalCities?.cities ?? []).map((c) => ({
      id: c.city_id,
      name: c.name,
      country: c.country,
      lat: c.lat,
      lon: c.lon,
      zoom: 10,
      status: c.status,
      cityRecord: c,
      bbox: c.bbox,
      note: c.status === 'calibrated_local'
        ? `Locally calibrated on 2016–2018 (${c.n_fp.toLocaleString()} 1 km cells, a_H = ${c.calibration?.stage_a_variants.full_training.toFixed(2)}×).`
        : (c.raw_only_reason ?? 'NASA LP DAAC raw observations only.'),
    }))
    const dynamicPending: PlacePreset[] = (globalCities?.pending_cities ?? []).map((p) => ({
      id: p.city_id,
      name: p.name,
      country: p.country,
      lat: p.lat,
      lon: p.lon,
      zoom: 9,
      status: 'pending_colab',
      bbox: p.bbox,
      note: `Colab NASA extraction in progress (awaiting tile${p.missing_tiles.length > 1 ? 's' : ''} ${p.missing_tiles.join(', ')}).`,
    }))
    const dynamicTransfer: PlacePreset[] = transferReport
      ? (() => {
          const [w, s, e, n] = transferReport.region.bbox_wsen
          return [
            {
              id: transferReport.region.id,
              name: transferReport.region.name,
              country: 'Australia',
              lat: (s + n) / 2,
              lon: (w + e) / 2,
              zoom: 7,
              status: transferReport.status === 'insufficient_overlap' ? 'insufficient_overlap' : 'evaluated',
              transferReport,
              bbox: transferReport.region.bbox_wsen,
              note:
                transferReport.status === 'insufficient_overlap'
                  ? `Preregistered transfer pilot excluded before scoring: ${transferReport.eligible_evaluation_months}/24 eligible months (${Object.keys(transferReport.excluded_months).length} months excluded).`
                  : transferReport.region.description,
            },
          ]
        })()
      : []
    return [
      ...STATIC_GLOBAL_PLACES.filter((x) => x.status === 'evaluated'),
      ...dynamicTransfer,
      ...dynamicDone,
      ...dynamicPending,
      ...STATIC_GLOBAL_PLACES.filter((x) => x.status === 'pending_colab'),
    ]
  }, [globalCities, transferReport])

  const filteredPlaces = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return allPlaces
    return allPlaces.filter(
      (p) => p.name.toLowerCase().includes(q) || p.country.toLowerCase().includes(q) || p.id.toLowerCase().includes(q)
    )
  }, [query, allPlaces])

  // Initialize Leaflet map once
  useEffect(() => {
    const el = containerRef.current
    if (!el || mapRef.current) return

    const map = L.map(el, {
      center: [39.5, -98.5],
      zoom: 4,
      minZoom: 2,
      maxZoom: 15,
      worldCopyJump: true,
      zoomControl: true,
    })

    const tileGroup = L.layerGroup().addTo(map)
    const polyGroup = L.layerGroup().addTo(map)
    const cityGroup = L.layerGroup().addTo(map)
    const pinGroup = L.layerGroup().addTo(map)

    map.on('mousemove', (e: L.LeafletMouseEvent) => {
      setCursor({ lat: e.latlng.lat, lon: e.latlng.lng, zoom: map.getZoom() })
    })
    map.on('zoomend', () => {
      const c = map.getCenter()
      setCursor({ lat: c.lat, lon: c.lng, zoom: map.getZoom() })
    })

    mapRef.current = map
    tileGroupRef.current = tileGroup
    polyGroupRef.current = polyGroup
    cityGroupRef.current = cityGroup
    pinGroupRef.current = pinGroup

    return () => {
      map.remove()
      mapRef.current = null
      tileGroupRef.current = null
      polyGroupRef.current = null
      cityGroupRef.current = null
      pinGroupRef.current = null
    }
  }, [])

  // Render completed Colab NASA cities + pending expansion pins
  useEffect(() => {
    const cityGroup = cityGroupRef.current
    const pinGroup = pinGroupRef.current
    const map = mapRef.current
    if (!cityGroup || !pinGroup || !map) return
    cityGroup.clearLayers()
    pinGroup.clearLayers()

    for (const c of globalCities?.cities ?? []) {
      const [w, s, e, n] = c.bbox
      const isSel = selectedCity?.city_id === c.city_id
      const isCal = c.status === 'calibrated_local'
      const color = isSel ? '#facc15' : isCal ? '#38bdf8' : '#f59e0b'

      const rect = L.rectangle([[s, w], [n, e]], {
        color,
        weight: isSel ? 2.5 : 1.5,
        dashArray: isCal ? undefined : '4 3',
        fillColor: color,
        fillOpacity: isSel ? 0.28 : 0.14,
      })
      const ahTxt = isCal && c.calibration ? `a_H = ${c.calibration.stage_a_variants.full_training.toFixed(2)}×` : 'raw observations only'
      const tip = `${c.name} — NASA LP DAAC (${ahTxt}, ${c.n_fp.toLocaleString()} cells)`
      rect.bindTooltip(tip, { sticky: true })
      const onPick = () => {
        setPendingNotice(null)
        setSelectedTransfer(null)
        setSelectedCity(c)
        map.flyTo([c.lat, c.lon], 10, { duration: 0.55 })
      }
      rect.on('click', onPick)
      rect.addTo(cityGroup)

      const dot = L.circleMarker([c.lat, c.lon], {
        radius: isSel ? 7 : 5,
        color: '#090d11',
        weight: 1.2,
        fillColor: color,
        fillOpacity: 0.92,
      })
      dot.bindTooltip(tip, { direction: 'top' })
      dot.on('click', onPick)
      dot.addTo(cityGroup)
    }

    if (transferReport) {
      const [w, s, e, n] = transferReport.region.bbox_wsen
      const isSel = selectedTransfer?.region.id === transferReport.region.id
      const isInsuff = transferReport.status === 'insufficient_overlap'
      const color = isSel ? '#facc15' : isInsuff ? '#f87171' : '#4ade80'
      const rect = L.rectangle([[s, w], [n, e]], {
        color,
        weight: isSel ? 2.5 : 1.8,
        dashArray: isInsuff ? '6 4' : undefined,
        fillColor: color,
        fillOpacity: isSel ? 0.28 : 0.16,
      })
      const tip = isInsuff
        ? `${transferReport.region.name} — Insufficient overlap (${transferReport.eligible_evaluation_months}/24 eligible months; scores withheld)`
        : `${transferReport.region.name} — Evaluated transfer pilot`
      rect.bindTooltip(tip, { sticky: true })
      const onPickTransfer = () => {
        setPendingNotice(null)
        setSelectedCity(null)
        setSelectedTransfer(transferReport)
        map.flyTo([(s + n) / 2, (w + e) / 2], 7, { duration: 0.55 })
      }
      rect.on('click', onPickTransfer)
      rect.addTo(cityGroup)

      const dot = L.circleMarker([(s + n) / 2, (w + e) / 2], {
        radius: isSel ? 7.5 : 6,
        color: '#090d11',
        weight: 1.4,
        fillColor: color,
        fillOpacity: 0.94,
      })
      dot.bindTooltip(tip, { direction: 'top' })
      dot.on('click', onPickTransfer)
      dot.addTo(cityGroup)
    }

    for (const p of allPlaces.filter((x) => x.status === 'pending_colab')) {
      const marker = L.circleMarker([p.lat, p.lon], {
        radius: 5.5,
        color: '#94a3b8',
        weight: 1.5,
        dashArray: '3 3',
        fillColor: '#334155',
        fillOpacity: 0.72,
      })
      marker.bindTooltip(`${p.name} — Pending Colab extraction (uncalibrated)`, { direction: 'top' })
      marker.on('click', () => {
        setSelectedCity(null)
        setSelectedTransfer(null)
        setPendingNotice(p)
        map.flyTo([p.lat, p.lon], p.zoom, { duration: 0.55 })
      })
      marker.addTo(pinGroup)
    }
  }, [globalCities, selectedCity, transferReport, selectedTransfer, allPlaces])

  // Swap basemap tiles (+ optional city/border label overlay)
  useEffect(() => {
    const group = tileGroupRef.current
    if (!group) return
    group.clearLayers()
    const cfg = BASEMAPS[basemap]
    L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: 18,
    }).addTo(group)
    if (cfg.overlayUrl) {
      L.tileLayer(cfg.overlayUrl, {
        maxZoom: 18,
        pane: 'overlayPane',
      }).addTo(group)
    }
  }, [basemap])

  // Draw evaluated region GeoJSON polygons whenever areas or selection change
  useEffect(() => {
    const group = polyGroupRef.current
    const map = mapRef.current
    if (!group || !map) return
    group.clearLayers()

    for (const o of outlines) {
      const isSel = o.id === selected
      const area = byId.get(o.id)
      const latLngRings = o.rings.map((ring) => ring.map(([lon, lat]) => [lat, lon] as [number, number]))
      const poly = L.polygon(latLngRings, {
        color: isSel ? '#e5a43b' : '#4ade80',
        weight: isSel ? 2.5 : 1.5,
        fillColor: isSel ? '#e5a43b' : '#4ade80',
        fillOpacity: isSel ? 0.24 : 0.12,
      })
      poly.bindTooltip(`${area?.name ?? o.name} — Evaluated (NASA LP DAAC 1 km verified)`, { sticky: true })
      poly.on('click', () => {
        setPendingNotice(null)
        setSelectedCity(null)
        setSelectedTransfer(null)
        onSelect(o.id)
        map.flyToBounds(poly.getBounds().pad(0.25), { duration: 0.5 })
      })
      poly.addTo(group)
    }
  }, [outlines, selected, byId, onSelect])

  const jumpToPlace = (place: PlacePreset) => {
    const map = mapRef.current
    setQuery(place.name)
    setSearchOpen(false)
    if (place.status === 'evaluated' && place.regionId) {
      setPendingNotice(null)
      setSelectedCity(null)
      setSelectedTransfer(null)
      onSelect(place.regionId)
    } else if (place.transferReport) {
      setPendingNotice(null)
      setSelectedCity(null)
      setSelectedTransfer(place.transferReport)
    } else if (place.cityRecord) {
      setPendingNotice(null)
      setSelectedTransfer(null)
      setSelectedCity(place.cityRecord)
    } else {
      setSelectedCity(null)
      setSelectedTransfer(null)
      setPendingNotice(place)
    }
    if (map) {
      const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      if (reduced) map.setView([place.lat, place.lon], place.zoom)
      else map.flyTo([place.lat, place.lon], place.zoom, { duration: 0.65 })
    }
  }

  const fitEvaluated = () => {
    const map = mapRef.current
    setPendingNotice(null)
    setSelectedCity(null)
    setSelectedTransfer(null)
    if (!map) return
    map.flyTo([45.5, -122.0], 4, { duration: 0.5 })
  }

  const fitUsCities = () => {
    const map = mapRef.current
    setPendingNotice(null)
    setSelectedTransfer(null)
    if (!map) return
    map.flyTo([39.5, -98.5], 4, { duration: 0.5 })
  }

  const fitMorocco = () => {
    const map = mapRef.current
    setPendingNotice(null)
    setSelectedTransfer(null)
    if (!map) return
    map.flyTo([31.5, -7.2], 5, { duration: 0.5 })
  }

  const showWorld = () => {
    const map = mapRef.current
    if (!map) return
    map.flyTo([24.0, 5.0], 2, { duration: 0.55 })
  }

  const focusArea = (id: string) => {
    setPendingNotice(null)
    setSelectedCity(null)
    onSelect(id)
    const map = mapRef.current
    const o = outlines.find((x) => x.id === id)
    if (!map || !o) return
    const pts = o.rings.flat().map(([lon, lat]) => [lat, lon] as [number, number])
    if (pts.length) map.flyToBounds(L.latLngBounds(pts).pad(0.22), { duration: 0.5 })
  }

  return (
    <figure className={`gmap ${compact ? 'gmap--compact' : ''}`}>
      <div className="gmap__bar">
        <div className="gmap__searchwrap">
          <input
            type="search"
            className="gmap__search"
            placeholder={`Search city or region (${globalCities?.progress.n_cities_completed ?? 62} live US & Morocco cities, CA, BC, Top End, Athens)...`}
            aria-label="Search city or country to zoom map"
            value={query}
            onFocus={() => setSearchOpen(true)}
            onBlur={() => window.setTimeout(() => setSearchOpen(false), 180)}
            onChange={(e) => { setQuery(e.target.value); setSearchOpen(true) }}
          />
          {searchOpen && (
            <ul className="gmap__results" role="listbox" aria-label="Matching locations">
              {filteredPlaces.map((p) => (
                <li key={p.id}>
                  <button type="button" onMouseDown={(e) => { e.preventDefault(); jumpToPlace(p) }}>
                    <span><strong>{p.name}</strong> <small style={{ opacity: 0.65 }}>· {p.country}</small></span>
                    <span className={`gmap__tag gmap__tag--${p.status === 'evaluated' ? 'eval' : p.status === 'calibrated_local' ? 'city' : p.status === 'raw_only' ? 'raw' : p.status === 'insufficient_overlap' ? 'insuff' : 'pending'}`}>
                      {p.status === 'evaluated'
                        ? 'Evaluated'
                        : p.status === 'calibrated_local'
                          ? 'NASA Calibrated'
                          : p.status === 'raw_only'
                            ? 'Raw Only'
                            : p.status === 'insufficient_overlap'
                              ? 'Insufficient Overlap'
                              : 'Pending Colab'}
                    </span>
                  </button>
                </li>
              ))}
              {!filteredPlaces.length && (
                <li style={{ padding: '0.5rem', fontSize: '0.8rem', opacity: 0.65 }}>
                  No preset match — pan/zoom anywhere on Earth or run the Colab notebook for a custom bounding box.
                </li>
              )}
            </ul>
          )}
        </div>

        <div className="gmap__layers" role="group" aria-label="Map layers and views">
          {(['satellite', 'dark', 'streets'] as BasemapId[]).map((id) => (
            <button
              key={id}
              type="button"
              className={`gmap__btn ${basemap === id ? 'is-active' : ''}`}
              onClick={() => setBasemap(id)}
            >
              {BASEMAPS[id].label}
            </button>
          ))}
          <button type="button" className="gmap__btn" onClick={fitEvaluated}>CA + BC</button>
          {globalCities && (
            <>
              <button type="button" className="gmap__btn" onClick={fitUsCities}>
                Live Cities ({globalCities.progress.n_cities_completed}/{globalCities.progress.n_cities_total})
              </button>
              <button type="button" className="gmap__btn" onClick={fitMorocco}>Morocco (21)</button>
            </>
          )}
          <button type="button" className="gmap__btn" onClick={showWorld}>World</button>
        </div>
      </div>

      <div className="gmap__stage">
        <div
          ref={containerRef}
          className="gmap__canvas"
          role="application"
          aria-label="Interactive global map. Scroll or click +/- to zoom to city level. Gold/green polygons are evaluated NASA LP DAAC regions."
        />
        <div className="gmap__hud" aria-hidden="true">
          {cursor.lat.toFixed(2)}°{cursor.lat >= 0 ? 'N' : 'S'}, {Math.abs(cursor.lon).toFixed(2)}°{cursor.lon >= 0 ? 'E' : 'W'} · z{cursor.zoom} ({zoomScaleLabel(cursor.zoom)})
        </div>
      </div>

      {!compact && (
        <div className="gmap__legend" aria-label="Map region status categories">
          <span className="gmap__legitem"><i className="gmap__swatch gmap__swatch--eval" /> Evaluated ({outlines.length} benchmark regions + {globalCities?.progress.n_cities_calibrated ?? 41} calibrated cities)</span>
          <span className="gmap__legitem"><i className="gmap__swatch gmap__swatch--raw" /> Data available, unevaluated / raw only ({globalCities?.progress.n_cities_raw_only ?? 21} cities)</span>
          <span className="gmap__legitem"><i className="gmap__swatch gmap__swatch--insuff" /> Insufficient overlap (Top End: {transferReport?.eligible_evaluation_months ?? 22}/24 eligible months)</span>
        </div>
      )}

      {!compact && regionEvidenceCard && !selectedCity && !selectedTransfer && !pendingNotice && (
        <section className="gmap__ecard" aria-label={`${regionEvidenceCard.regionName} region evidence card`}>
          <div className="gmap__ecard-head">
            <div>
              <span className="gmap__kicker">Region Evidence Card · generated from evaluation artifact</span>
              <h3>{regionEvidenceCard.regionName}</h3>
            </div>
            <span className="gmap__tag gmap__tag--eval">Evaluated · {regionEvidenceCard.nEligible}/{regionEvidenceCard.nTotal} complete months</span>
          </div>
          <dl className="gmap__ecard-grid">
            <div>
              <dt>What did we test here?</dt>
              <dd>
                <strong>{regionEvidenceCard.regionName}</strong> across 2022–2025 open months (calibrated on 2016–2018; 2020–2021 sealed separately) using MODIS Aqua (<code>MYD14A1</code>) and VIIRS SNPP (<code>VNP14A1</code>) — <strong>{regionEvidenceCard.nEligible}</strong> complete paired months ({regionEvidenceCard.partialCount} partial withheld).
              </dd>
            </div>
            <div>
              <dt>How reliable were the conclusions?</dt>
              <dd>
                <strong>{regionEvidenceCard.correct} correct</strong>, <strong>{regionEvidenceCard.wrong} wrong</strong>, and <strong>{regionEvidenceCard.withheldEligible} withheld</strong> on complete months
                {regionEvidenceCard.aiMae !== null && regionEvidenceCard.rawMae !== null
                  ? ` (rate error ${regionEvidenceCard.aiMae.toFixed(4)} vs. raw ${regionEvidenceCard.rawMae.toFixed(4)}).`
                  : '.'}
              </dd>
            </div>
            <div>
              <dt>What should I watch for?</dt>
              <dd>{regionEvidenceCard.watchFor}</dd>
            </div>
            <div>
              <dt>What can I try?</dt>
              <dd className="gmap__ecard-actions">
                <Link
                  className="gmap__ozbtn"
                  to={`/mission?view=case&mode=guided&case=${encodeURIComponent(regionEvidenceCard.defaultCaseId)}`}
                >
                  Investigate a month with Professor Oz
                </Link>
                <Link
                  className="gmap__btn"
                  to={`/mission?view=case&mode=expert&case=${encodeURIComponent(regionEvidenceCard.defaultCaseId)}`}
                >
                  Open {regionEvidenceCard.defaultCaseLabel} in Expert
                </Link>
              </dd>
            </div>
          </dl>
        </section>
      )}

      {selectedCity && (
        <div className="gmap__citycard" role="region" aria-label={`${selectedCity.name} NASA extraction details`}>
          <div className="gmap__cityhead">
            <div>
              <strong>{selectedCity.name}</strong>{' '}
              <span className={`gmap__tag ${selectedCity.status === 'calibrated_local' ? 'gmap__tag--city' : 'gmap__tag--raw'}`}>
                {selectedCity.status === 'calibrated_local' ? 'NASA Colab · Calibrated locally' : 'NASA Colab · Raw observations only'}
              </span>
              {selectedCity.eval_2022_2025.best_mae_method && (
                <>
                  {' '}
                  <span className="gmap__tag gmap__tag--eval">
                    Lowest 2022–2025 MAE: {CITY_METHOD_LABEL[selectedCity.eval_2022_2025.best_mae_method]}
                  </span>
                </>
              )}
              <small>
                {selectedCity.city_id} · {selectedCity.n_fp.toLocaleString()} 1 km sinusoidal cells · Tile{selectedCity.tiles.length > 1 ? 's' : ''} {selectedCity.tiles.join(', ')} · 2020–2021 sealed excluded
                {selectedCity.january_rebuild_required ? ' · Legacy v1 checkpoint (January withheld pending v2 rebuild)' : ''}
              </small>
            </div>
            <button type="button" className="gmap__btn" onClick={() => setSelectedCity(null)}>Close</button>
          </div>

          {selectedCity.status === 'calibrated_local' && selectedCity.calibration ? (
            <dl className="gmap__citykpis">
              <div>
                <dt>Local Stage A a_H (2016–2018)</dt>
                <dd>
                  <strong>{selectedCity.calibration.stage_a_variants.full_training.toFixed(3)}×</strong>
                  <small>LOYO [{selectedCity.calibration.stage_a_envelope[0].toFixed(2)}–{selectedCity.calibration.stage_a_envelope[1].toFixed(2)}×]</small>
                </dd>
              </div>
              <div>
                <dt>2016–2018 LOYO OOF MAE</dt>
                <dd>
                  <strong>{fmtNum(selectedCity.calibration.oof_mae_2016_2018, 5)}</strong>
                  <small>fold a_H recomputed</small>
                </dd>
              </div>
              <div>
                <dt>2022–2025 Eligible Months</dt>
                <dd>
                  <strong>{selectedCity.eval_2022_2025.n_paired_eligible} / {selectedCity.eval_2022_2025.n_months_total}</strong>
                  <small>
                    {selectedCity.eval_2022_2025.n_partial_withheld} withheld
                    {(selectedCity.eval_2022_2025.n_missing_tile_days_viirs ?? 0) > 0
                      ? ` (${selectedCity.eval_2022_2025.n_missing_tile_days_viirs} missing-tile VIIRS d)`
                      : ''}
                  </small>
                </dd>
              </div>
              <div>
                <dt>2022–2025 MAE (Raw / a_H / Seas / AI)</dt>
                <dd>
                  <strong>
                    {fmtNum(selectedCity.eval_2022_2025.raw_mae, 4)} / {fmtNum(selectedCity.eval_2022_2025.stage_a_mae, 4)} / {fmtNum(selectedCity.eval_2022_2025.seasonal_mae, 4)} / {fmtNum(selectedCity.eval_2022_2025.residual_ai_mae, 4)}
                  </strong>
                  <small>local model only (no CA/BC transfer)</small>
                </dd>
              </div>
            </dl>
          ) : (
            <p className="gmap__citynote">
              {selectedCity.raw_only_reason} Open 2022–2025 paired-eligible months: <strong>{selectedCity.eval_2022_2025.n_paired_eligible}/{selectedCity.eval_2022_2025.n_months_total}</strong> (Aqua fire cell-days: {selectedCity.eval_2022_2025.aqua_fire_cell_days}, VIIRS: {selectedCity.eval_2022_2025.viirs_fire_cell_days}).
            </p>
          )}

          {(() => {
            const months = selectedCity.monthly_2022_2025
            const maxR = Math.max(
              0.01,
              ...months.flatMap((m) => [m.r_aqua ?? 0, m.r_viirs ?? 0, m.r_ai ?? 0]),
            )
            return (
              <div className="gmap__sparkwrap">
                <div className="gmap__sparkhead">
                  <span>Open 2022–2025 monthly fire rate (Aqua vs VIIRS raw{selectedCity.status === 'calibrated_local' ? ' vs Residual AI' : ''})</span>
                  <span>Peak {maxR.toFixed(3)} / 1k cell-days</span>
                </div>
                <div className="gmap__spark" aria-label="Monthly fire activity rates 2022 to 2025">
                  {months.map((m) => (
                    <div
                      key={m.ym}
                      className={`gmap__sparkcol ${m.elig ? '' : 'is-partial'}`}
                      title={`${m.ym} (${m.elig ? 'eligible' : `partial: Aqua ${m.a_days}/${m.days}d, VIIRS ${m.v_days}/${m.days}d`}) · Aqua ${fmtNum(m.r_aqua, 4)} · VIIRS ${fmtNum(m.r_viirs, 4)}${m.r_ai !== null ? ` · AI ${fmtNum(m.r_ai, 4)}` : ''}`}
                    >
                      <i className="gmap__bar gmap__bar--aqua" style={{ height: `${Math.min(100, ((m.r_aqua ?? 0) / maxR) * 100)}%` }} />
                      <i className="gmap__bar gmap__bar--viirs" style={{ height: `${Math.min(100, ((m.r_viirs ?? 0) / maxR) * 100)}%` }} />
                      {m.r_ai !== null && (
                        <i className="gmap__bar gmap__bar--ai" style={{ height: `${Math.min(100, (m.r_ai / maxR) * 100)}%` }} />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )
          })()}
        </div>
      )}

      {selectedTransfer && (() => {
        const excludedEntries = Object.values(selectedTransfer.excluded_months)
        const reasonCounts: Record<string, number> = {}
        for (const reasons of excludedEntries) {
          for (const r of reasons) reasonCounts[r] = (reasonCounts[r] ?? 0) + 1
        }
        const reasonSummary = Object.entries(reasonCounts)
          .sort((a, b) => b[1] - a[1])
          .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`)
          .join(' · ')
        const trainSummary = Object.entries(selectedTransfer.complete_training_weeks_by_year)
          .map(([y, w]) => `${y}: ${w}w`)
          .join(', ')
        return (
          <div className="gmap__citycard gmap__citycard--insuff" role="region" aria-label={`${selectedTransfer.region.name} region evidence card`}>
            <div className="gmap__cityhead">
              <div>
                <strong>{selectedTransfer.region.name}</strong>{' '}
                <span className="gmap__tag gmap__tag--insuff">
                  {selectedTransfer.status === 'insufficient_overlap' ? 'Insufficient overlap · Scores withheld' : 'Evaluated transfer pilot'}
                </span>
                <small>
                  {selectedTransfer.region.id} · {selectedTransfer.footprint_cells.toLocaleString()} native 1 km cells · {selectedTransfer.products.aqua} + {selectedTransfer.products.viirs} · {selectedTransfer.protocol_version}
                </small>
              </div>
              <button type="button" className="gmap__btn" onClick={() => setSelectedTransfer(null)}>Close</button>
            </div>
            <dl className="gmap__ecard-grid">
              <div>
                <dt>What did we test here?</dt>
                <dd>
                  <strong>{selectedTransfer.region.name}</strong> (2016–2018 overlap {trainSummary}; 2022–2025 open evaluation) using MODIS Aqua (<code>{selectedTransfer.products.aqua}</code>) and VIIRS SNPP (<code>{selectedTransfer.products.viirs}</code>) — <strong>{selectedTransfer.eligible_evaluation_months} of 48</strong> complete paired months.
                </dd>
              </div>
              <div>
                <dt>How reliable were the conclusions?</dt>
                <dd>
                  <strong>0 issued · scores withheld pre-scoring.</strong> {selectedTransfer.eligible_evaluation_months} eligible months fell below the preregistered minimum of 24, so 2022–2025 test metrics remain unopened.
                </dd>
              </div>
              <div>
                <dt>What should I watch for?</dt>
                <dd>
                  <strong>{excludedEntries.length} months excluded</strong> by real NASA archive gaps ({reasonSummary || 'partial coverage'}). Training overlap met the 26-week/year gate, but evaluation overlap did not.
                </dd>
              </div>
              <div>
                <dt>What can I try?</dt>
                <dd className="gmap__ecard-actions">
                  <Link className="gmap__ozbtn" to="/mission?view=case&mode=guided&case=GAUL-3218%3A2025-06">
                    Investigate a month with Professor Oz
                  </Link>
                  <button type="button" className="gmap__btn" onClick={fitEvaluated}>
                    Back to evaluated CA &amp; BC
                  </button>
                </dd>
              </div>
            </dl>
          </div>
        )
      })()}

      {pendingNotice && (
        <div className="gmap__notice" role="status">
          <div>
            <strong>{pendingNotice.name} ({pendingNotice.country}) — Pending Colab NASA Extraction (Uncalibrated)</strong>
            <small>
              {pendingNotice.note} California &amp; British Columbia factors are NEVER inherited here.
              {pendingNotice.bbox ? ` BBox [${pendingNotice.bbox.join(', ')}]` : ''} · Run{' '}
              <code>notebooks/THE_THIRD_EYE_Global_NASA_Colab.ipynb</code> to extract MYD14A1/VNP14A1 and export a verified bundle.
            </small>
          </div>
          <button type="button" className="gmap__btn" onClick={fitEvaluated}>Back to Evaluated Regions</button>
        </div>
      )}

      <div className="gmap__quickcities" aria-label="Quick city zoom">
        <span className="gmap__quicklabel">Zoom to city:</span>
        {['US-LOSANGELES', 'US-PARADISE', 'US-MIAMI', 'US-NEWYORK', 'US-DENVER', 'US-MAUI', 'bc-kelowna', 'MA-CASABLANCA', 'MA-TETOUAN', 'AU-TOP-END-SAVANNA-V1'].map((pid) => {
          const p = allPlaces.find((x) => x.id === pid)
          if (!p) return null
          return (
            <button key={pid} type="button" className="gmap__btn" onClick={() => jumpToPlace(p)}>
              {p.name.split(' / ')[0].split(',')[0]}
            </button>
          )
        })}
      </div>

      <ul className="wb__arealist" aria-label="Evaluated regions">
        {areas.map((area) => (
          <li key={area.id}>
            <button
              type="button"
              aria-pressed={area.id === selected}
              onClick={() => focusArea(area.id)}
              data-access={area.access ?? 'none'}
            >
              <i aria-hidden="true" />
              <span>
                <b>{area.name}</b>
                <small>{area.role ? `${ROLE_TEXT[area.role]} · ` : ''}Evaluated (NASA LP DAAC verified)</small>
              </span>
            </button>
          </li>
        ))}
      </ul>

      {!compact && (
        <figcaption className="gmap__caption">
          Interactive global map (zoom z2 world to z15 city streets). Green/gold polygons mark primary statewide evaluated
          benchmarks (California and British Columbia). Cyan city boxes ({globalCities?.progress.n_cities_calibrated ?? 0})
          are locally calibrated via NASA LP DAAC Colab extraction (41 USA + 21 Morocco = {globalCities?.progress.n_cities_completed ?? 62}/{globalCities?.progress.n_cities_total ?? 62} live cities across {globalCities?.progress.n_tiles_completed ?? 17}/{globalCities?.progress.n_tiles_total ?? 17} tiles; 2016–2018 training, per-tile daily completeness,
          2020–2021 sealed excluded; zero cross-region transfer); amber dashed boxes ({globalCities?.progress.n_cities_raw_only ?? 0})
          are raw-observations-only cities; rose dashed boxes mark preregistered transfer pilots excluded for insufficient overlap
          (Northern Australia Top End: {transferReport?.eligible_evaluation_months ?? 22}/24 eligible months); slate pins ({globalCities?.progress.n_cities_pending ?? 0} in active batch + international)
          await extraction.
          {globalCities?.method_comparison_summary && (
            <>
              {' '}
              <strong>Where calibration helps on small city boxes:</strong>{' '}
              {globalCities.method_comparison_summary.honest_finding}
            </>
          )}
        </figcaption>
      )}
    </figure>
  )
}
