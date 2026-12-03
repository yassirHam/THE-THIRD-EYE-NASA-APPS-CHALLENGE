import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { AreaView } from './model'
import { OUTLINES as REGISTERED } from './geo'
import './globalMap.css'

export type PlacePreset = {
  id: string
  name: string
  country: string
  lat: number
  lon: number
  zoom: number
  status: 'evaluated' | 'pending_colab'
  regionId?: string
  bbox?: [number, number, number, number] // [west, south, east, north]
  note: string
}

const GLOBAL_PLACES: PlacePreset[] = [
  // Evaluated NASA LP DAAC regions & cities
  { id: 'ca-state', name: 'California (Statewide)', country: 'USA', lat: 37.2, lon: -119.5, zoom: 6, status: 'evaluated', regionId: 'GAUL-3218', note: 'Cell-level NASA LP DAAC verified (473,731 1 km cells).' },
  { id: 'ca-la', name: 'Los Angeles, CA', country: 'USA', lat: 34.0522, lon: -118.2437, zoom: 11, status: 'evaluated', regionId: 'GAUL-3218', note: 'Inside evaluated California GAUL-3218 footprint.' },
  { id: 'ca-paradise', name: 'Paradise / Butte County, CA', country: 'USA', lat: 39.7596, lon: -121.6219, zoom: 11, status: 'evaluated', regionId: 'GAUL-3218', note: 'Inside evaluated California GAUL-3218 footprint.' },
  { id: 'ca-redding', name: 'Redding / Park Fire corridor, CA', country: 'USA', lat: 40.5865, lon: -122.3917, zoom: 10, status: 'evaluated', regionId: 'GAUL-3218', note: 'Inside evaluated California GAUL-3218 footprint.' },
  { id: 'bc-state', name: 'British Columbia (Province)', country: 'Canada', lat: 54.0, lon: -125.0, zoom: 5, status: 'evaluated', regionId: 'GAUL-826', note: 'Cell-level NASA LP DAAC verified (1,101,703 1 km cells).' },
  { id: 'bc-kelowna', name: 'Kelowna, BC', country: 'Canada', lat: 49.8880, lon: -119.4960, zoom: 11, status: 'evaluated', regionId: 'GAUL-826', note: 'Inside evaluated British Columbia GAUL-826 footprint.' },
  { id: 'bc-kamloops', name: 'Kamloops, BC', country: 'Canada', lat: 50.6745, lon: -120.3273, zoom: 11, status: 'evaluated', regionId: 'GAUL-826', note: 'Inside evaluated British Columbia GAUL-826 footprint.' },
  // Global expansion cities/countries — explicitly UNCALIBRATED until Colab NASA pipeline runs
  { id: 'ma-rif', name: 'Tangier–Tetouan / Rif, Morocco', country: 'Morocco', lat: 35.57, lon: -5.37, zoom: 9, status: 'pending_colab', bbox: [-6.1, 34.6, -4.2, 35.9], note: 'Mediterranean forest belt; run Colab NASA extraction to calibrate locally.' },
  { id: 'gr-athens', name: 'Athens / Attica, Greece', country: 'Greece', lat: 37.9838, lon: 23.7275, zoom: 10, status: 'pending_colab', bbox: [22.9, 37.6, 24.1, 38.4], note: 'Eastern Mediterranean wildfire corridor; pending Colab NASA calibration.' },
  { id: 'pt-leiria', name: 'Leiria / Central Portugal', country: 'Portugal', lat: 39.7436, lon: -8.8071, zoom: 9, status: 'pending_colab', bbox: [-9.2, 39.3, -7.8, 40.5], note: 'Iberian pine/eucalyptus belt; pending Colab NASA calibration.' },
  { id: 'au-sydney', name: 'Sydney / New South Wales', country: 'Australia', lat: -33.8688, lon: 151.2093, zoom: 9, status: 'pending_colab', bbox: [149.5, -35.2, 152.0, -32.5], note: 'Southeastern Australia bushfire region; pending Colab NASA calibration.' },
  { id: 'br-para', name: 'Pará / Eastern Amazon', country: 'Brazil', lat: -3.4653, lon: -52.2159, zoom: 7, status: 'pending_colab', bbox: [-56.0, -8.5, -47.0, -1.0], note: 'Tropical deforestation-fire frontier; pending Colab NASA calibration.' },
  { id: 'za-cape', name: 'Cape Town / Western Cape', country: 'South Africa', lat: -33.9249, lon: 18.4241, zoom: 10, status: 'pending_colab', bbox: [18.2, -34.4, 20.0, -33.0], note: 'Fynbos fire regime; pending Colab NASA calibration.' },
  { id: 'ca-alberta', name: 'Fort McMurray / Alberta', country: 'Canada', lat: 56.7267, lon: -111.3790, zoom: 8, status: 'pending_colab', bbox: [-115.0, 55.0, -110.0, 58.0], note: 'Boreal forest expansion region; pending Colab NASA calibration.' },
  { id: 'us-oregon', name: 'Medford / Southern Oregon', country: 'USA', lat: 42.3265, lon: -122.8756, zoom: 9, status: 'pending_colab', bbox: [-124.5, 42.0, -120.5, 44.5], note: 'Pacific Northwest expansion region; pending Colab NASA calibration.' },
]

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
  const pinGroupRef = useRef<L.LayerGroup | null>(null)

  const [basemap, setBasemap] = useState<BasemapId>('satellite')
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [cursor, setCursor] = useState<{ lat: number; lon: number; zoom: number }>({ lat: 45.5, lon: -122.0, zoom: 4 })
  const [pendingNotice, setPendingNotice] = useState<PlacePreset | null>(null)

  const byId = useMemo(() => new Map(areas.map((a) => [a.id, a])), [areas])
  const outlines = useMemo(() => REGISTERED.filter((o) => byId.has(o.id)), [byId])

  const filteredPlaces = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return GLOBAL_PLACES
    return GLOBAL_PLACES.filter(
      (p) => p.name.toLowerCase().includes(q) || p.country.toLowerCase().includes(q)
    )
  }, [query])

  // Initialize Leaflet map once
  useEffect(() => {
    const el = containerRef.current
    if (!el || mapRef.current) return

    const map = L.map(el, {
      center: [45.5, -122.0],
      zoom: 4,
      minZoom: 2,
      maxZoom: 15,
      worldCopyJump: true,
      zoomControl: true,
    })

    const tileGroup = L.layerGroup().addTo(map)
    const polyGroup = L.layerGroup().addTo(map)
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
    pinGroupRef.current = pinGroup

    // Add global expansion markers (explicitly labeled pending Colab NASA extraction)
    for (const p of GLOBAL_PLACES.filter((x) => x.status === 'pending_colab')) {
      const marker = L.circleMarker([p.lat, p.lon], {
        radius: 6,
        color: '#94a3b8',
        weight: 1.5,
        dashArray: '3 3',
        fillColor: '#334155',
        fillOpacity: 0.72,
      })
      marker.bindTooltip(`${p.name} — Pending Colab extraction (uncalibrated)`, { direction: 'top' })
      marker.on('click', () => {
        setPendingNotice(p)
        map.flyTo([p.lat, p.lon], p.zoom, { duration: 0.55 })
      })
      marker.addTo(pinGroup)
    }

    return () => {
      map.remove()
      mapRef.current = null
      tileGroupRef.current = null
      polyGroupRef.current = null
      pinGroupRef.current = null
    }
  }, [])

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
      onSelect(place.regionId)
    } else {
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
    if (!map) return
    map.flyTo([45.5, -122.0], 4, { duration: 0.5 })
  }

  const showWorld = () => {
    const map = mapRef.current
    if (!map) return
    map.flyTo([24.0, 5.0], 2, { duration: 0.55 })
  }

  const focusArea = (id: string) => {
    setPendingNotice(null)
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
            placeholder="Search city or country (e.g. Los Angeles, Kelowna, Athens, Morocco)..."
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
                    <span className={`gmap__tag ${p.status === 'evaluated' ? 'gmap__tag--eval' : 'gmap__tag--pending'}`}>
                      {p.status === 'evaluated' ? 'Evaluated' : 'Pending Colab'}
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
        {['ca-la', 'ca-paradise', 'bc-kelowna', 'ma-rif', 'gr-athens', 'au-sydney', 'br-para'].map((pid) => {
          const p = GLOBAL_PLACES.find((x) => x.id === pid)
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
          Interactive global map (zoom z2 world to z15 city streets). Shaded polygons mark cell-level evaluated regions
          (California and British Columbia). Dashed global pins mark uncalibrated expansion targets ready for local NASA
          Earthdata extraction via <code>notebooks/THE_THIRD_EYE_Global_NASA_Colab.ipynb</code> — calibration factors are never transferred across regions.
        </figcaption>
      )}
    </figure>
  )
}
