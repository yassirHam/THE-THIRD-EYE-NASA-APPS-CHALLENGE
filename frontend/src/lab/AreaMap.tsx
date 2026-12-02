import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import type { AreaView } from './model'
import { OUTLINES as REGISTERED, boxOf, type Box, type Outline } from './geo'

/** The access states the map and the list distinguish. Raw availability is not a calibration. */
export const ACCESS_TEXT = {
  evaluated: 'Evaluated comparison',
  blocked: 'Comparison blocked',
  raw_only: 'Raw observations only',
  unavailable: 'Unavailable',
  none: 'No data loaded',
} as const
type AccessKey = keyof typeof ACCESS_TEXT
const ROLE_TEXT = { primary_region: 'Primary region', backup_region: 'Backup region', predeclared_sub_area: 'Sub-area' } as const

const ASPECT = 0.62 // frame height / width
const WORLD: Box = { west: -142, south: 30, east: -110, north: 62 }
const accessOf = (area?: AreaView): AccessKey => (area ? area.access ?? 'none' : 'none')

function fitBox(box: Box | undefined) {
  const b = box ?? WORLD
  const pad = Math.max(b.east - b.west, (b.north - b.south) / ASPECT) * 0.28 + 1.4
  const w = Math.max(8, b.east - b.west + pad * 2, (b.north - b.south + pad * 2) / ASPECT)
  return { cx: (b.west + b.east) / 2, cy: (b.south + b.north) / 2, w }
}

function centroidOf(outline: Outline): { lon: number; lat: number } {
  const pts = outline.rings[0] ?? []
  if (!pts.length) return { lon: 0, lat: 0 }
  let lon = 0
  let lat = 0
  for (const [x, y] of pts) { lon += x; lat += y }
  return { lon: lon / pts.length, lat: lat / pts.length }
}

/** Interactive pan-and-zoom map of registered evaluated areas on NASA Blue Marble.
 * Clicking a region on the map or quick-select pills smoothly focuses its boundary.
 * Only loaded artifact areas are drawn; background imagery is never coverage. */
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
  const byId = useMemo(() => new Map(areas.map((area) => [area.id, area])), [areas])
  const OUTLINES = useMemo(() => REGISTERED.filter((o) => byId.has(o.id)), [byId])
  const home = useMemo(() => fitBox(boxOf(OUTLINES)), [OUTLINES])
  const [view, setView] = useState(home)
  const animRef = useRef<number>(0)
  const viewRef = useRef(view)
  viewRef.current = view

  const animateTo = (target: { cx: number; cy: number; w: number }) => {
    cancelAnimationFrame(animRef.current)
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduced) { setView(target); return }
    const start = viewRef.current
    const t0 = performance.now()
    const dur = 260
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / dur)
      const ease = 1 - Math.pow(1 - p, 3)
      setView({
        cx: start.cx + (target.cx - start.cx) * ease,
        cy: start.cy + (target.cy - start.cy) * ease,
        w: start.w + (target.w - start.w) * ease,
      })
      if (p < 1) animRef.current = requestAnimationFrame(step)
    }
    animRef.current = requestAnimationFrame(step)
  }

  useEffect(() => { setView(home); return () => cancelAnimationFrame(animRef.current) }, [home])
  const [hover, setHover] = useState<string | undefined>()
  const [cursorGeo, setCursorGeo] = useState<{ lon: number; lat: number } | null>(null)
  const frame = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null)
  const suppress = useRef(false)

  const h = view.w * ASPECT
  const box = { x: view.cx - view.w / 2, y: -view.cy - h / 2, w: view.w, h }
  const zoomBy = (factor: number, at?: { lon: number; lat: number }) => setView((v) => {
    const w = Math.min(360, Math.max(3, v.w / factor))
    if (!at) return { ...v, w }
    const k = w / v.w
    return { cx: at.lon - (at.lon - v.cx) * k, cy: at.lat - (at.lat - v.cy) * k, w }
  })

  useEffect(() => {
    const el = frame.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const r = el.getBoundingClientRect()
      setView((v) => {
        const hh = v.w * ASPECT
        const lon = v.cx - v.w / 2 + ((event.clientX - r.left) / r.width) * v.w
        const lat = v.cy + hh / 2 - ((event.clientY - r.top) / r.height) * hh
        const w = Math.min(360, Math.max(3, v.w * (event.deltaY > 0 ? 1.15 : 1 / 1.15)))
        const k = w / v.w
        return { cx: lon - (lon - v.cx) * k, cy: lat - (lat - v.cy) * k, w }
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const down = (event: ReactPointerEvent) => { drag.current = { x: event.clientX, y: event.clientY, cx: view.cx, cy: view.cy, moved: false } }
  const move = (event: ReactPointerEvent) => {
    const el = frame.current
    if (el) {
      const r = el.getBoundingClientRect()
      const lon = view.cx - view.w / 2 + ((event.clientX - r.left) / r.width) * view.w
      const lat = view.cy + h / 2 - ((event.clientY - r.top) / r.height) * h
      setCursorGeo({ lon, lat })
    }
    const d = drag.current
    if (!d || !el) return
    const dx = event.clientX - d.x
    const dy = event.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 5) return
    if (!d.moved) { d.moved = true; el.setPointerCapture(event.pointerId) }
    const r = el.getBoundingClientRect()
    setView((v) => ({ ...v, cx: d.cx - (dx / r.width) * v.w, cy: d.cy + (dy / r.height) * v.w * ASPECT }))
  }
  const up = () => { suppress.current = drag.current?.moved ?? false; drag.current = null; window.setTimeout(() => { suppress.current = false }, 0) }
  const key = (event: KeyboardEvent) => {
    const step = view.w * 0.12
    if (event.key === '+' || event.key === '=') zoomBy(1.4)
    else if (event.key === '-') zoomBy(1 / 1.4)
    else if (event.key === 'ArrowLeft') setView((v) => ({ ...v, cx: v.cx - step }))
    else if (event.key === 'ArrowRight') setView((v) => ({ ...v, cx: v.cx + step }))
    else if (event.key === 'ArrowUp') setView((v) => ({ ...v, cy: v.cy + step }))
    else if (event.key === 'ArrowDown') setView((v) => ({ ...v, cy: v.cy - step }))
    else return
    event.preventDefault()
  }

  const focusOn = (id: string) => {
    onSelect(id)
    const outline = OUTLINES.find((o) => o.id === id)
    const b = outline ? boxOf([outline]) : undefined
    if (b) animateTo(fitBox(b))
  }

  const grid = box.w > 90 ? 20 : box.w > 40 ? 10 : box.w > 12 ? 5 : 2
  const ticks = (from: number, to: number) => { const out: number[] = []; for (let v = Math.ceil(from / grid) * grid; v <= to; v += grid) out.push(v); return out }
  const ring = (pts: Array<[number, number]>) => pts.map(([x, y]) => `${x},${-y}`).join(' ')
  const hovered = hover ? OUTLINES.find((o) => o.id === hover) : undefined
  const hoveredArea = hover ? byId.get(hover) : undefined
  const shown = areas.map((a) => ({ id: a.id, name: a.name, area: a }))

  if (!OUTLINES.length) return (
    <figure className="map wb__map">
      <ul className="wb__arealist" aria-label="Areas">{shown.map(({ id, name, area }) => <li key={id}><button type="button" aria-pressed={id === selected} onClick={() => onSelect(id)} data-access={accessOf(area)}><i aria-hidden="true" /><span><b>{name}</b><small>{area?.role ? ` · ` : ''}{ACCESS_TEXT[accessOf(area)]}</small></span></button></li>)}</ul>
      <figcaption className="map__caption">No boundary has been supplied for these areas yet, so none is drawn on the map.</figcaption>
    </figure>
  )

  return (
    <figure className={`map wb__map ${compact ? 'wb__map--compact' : ''}`}>
      <div className="map__frame wb__mapframe" ref={frame} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => { setHover(undefined); setCursorGeo(null) }} onKeyDown={key} tabIndex={0}
        role="application" aria-label="Interactive map of evaluated regions. Click a polygon to select and focus it, plus and minus zoom, arrow keys pan.">
        <svg className="map__svg" viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} aria-hidden="true">
          <image href={`${import.meta.env.BASE_URL}tex/earth_atmos_2048.webp`} x={-180} y={-90} width={360} height={180} preserveAspectRatio="none" className="map__earth" />
          <g className="map__grid">
            {ticks(box.x, box.x + box.w).map((x) => <line key={`x${x}`} x1={x} x2={x} y1={box.y} y2={box.y + box.h} />)}
            {ticks(box.y, box.y + box.h).map((y) => <line key={`y${y}`} x1={box.x} x2={box.x + box.w} y1={y} y2={y} />)}
          </g>
          {OUTLINES.map((o) => {
            const area = byId.get(o.id)
            const access = accessOf(area)
            const isSel = o.id === selected
            const c = centroidOf(o)
            const rPin = Math.max(0.45, box.w * 0.012)
            return (
              <g key={o.id} className={`map__group ${isSel ? 'is-selected' : ''}`}>
                {o.rings.map((r, i) => (
                  <polygon key={`${o.id}-${i}`} points={ring(r)} data-access={access} data-role={area?.role}
                    className={`map__area wb__area ${isSel ? 'is-selected' : ''}`}
                    onPointerEnter={() => setHover(o.id)} onPointerLeave={() => setHover(undefined)}
                    onClick={() => { if (!suppress.current) focusOn(o.id) }} />
                ))}
                <circle cx={c.lon} cy={-c.lat} r={rPin} fill={isSel ? '#e5a43b' : '#e5d9bc'} stroke="#080b0d" strokeWidth={rPin * 0.35} pointerEvents="none" />
                <text x={c.lon + rPin * 1.8} y={-c.lat + rPin * 0.6} fill="#e5d9bc" fontSize={Math.max(0.85, box.w * 0.028)} fontFamily="Chakra Petch, sans-serif" fontWeight={isSel ? 700 : 500} style={{ paintOrder: 'stroke', stroke: '#080b0d', strokeWidth: Math.max(0.18, box.w * 0.006), pointerEvents: 'none' }}>
                  {area?.name ?? o.name}
                </text>
              </g>
            )
          })}
        </svg>
        <div className="map__tools" role="group" aria-label="Map view">
          <button type="button" className="chip chip--quiet" onClick={() => zoomBy(1.5)} aria-label="Zoom in">+</button>
          <button type="button" className="chip chip--quiet" onClick={() => zoomBy(1 / 1.5)} aria-label="Zoom out">&minus;</button>
          <button type="button" className="chip chip--quiet" onClick={() => animateTo(home)}>All regions</button>
        </div>
        <span className="map__scale" aria-hidden="true">
          {cursorGeo ? `${cursorGeo.lat.toFixed(1)}°N, ${Math.abs(cursorGeo.lon).toFixed(1)}°W · ` : ''}{grid}&deg; grid
        </span>
        {hovered && <div className="wb__maptip" role="status"><b>{hoveredArea?.name ?? hovered.name}</b><span>{ACCESS_TEXT[accessOf(hoveredArea)]}</span></div>}
      </div>
      <ul className="wb__arealist" aria-label="Registered areas">
        {shown.map(({ id, name, area }) => {
          const access = accessOf(area)
          return <li key={id}><button type="button" aria-pressed={id === selected} disabled={!area} onClick={() => focusOn(id)} data-access={access}>
            <i aria-hidden="true" /><span><b>{name}</b><small>{area?.role ? `${ROLE_TEXT[area.role]} · ` : ''}{ACCESS_TEXT[access]}</small></span>
          </button></li>
        })}
      </ul>
      {!compact && (
        <>
          <ul className="wb__legend" aria-label="Map legend">
            {(['evaluated', 'blocked', 'raw_only', 'unavailable'] as const).map((k) => <li key={k}><i className="wb__swatch" data-access={k} aria-hidden="true" />{ACCESS_TEXT[k]}</li>)}
          </ul>
          <figcaption className="map__caption">Outlined polygons show cell-level evaluated regions (California and British Columbia). Surrounding Blue Marble imagery is geographic context only, not calibrated coverage.</figcaption>
        </>
      )}
    </figure>
  )
}
