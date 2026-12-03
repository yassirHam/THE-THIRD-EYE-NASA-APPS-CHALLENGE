import { useEffect } from 'react'

export type WhyVisualId =
  | 'dual-lens'
  | 'big-tile'
  | 'grid-rulers'
  | 'double-handover'
  | 'cloud-gaps'
  | 'cloud-hidden'
  | 'cloud-fraction'
  | 'seam-jump'
  | 'real-vs-seam'
  | 'overlap-bridge'
  | 'verdict-scale'
  | 'new-satellite'

export interface WhyCard {
  id: string
  /** Button prompt shown directly under Professor Orez's answer */
  prompt: string
  /** Short clear title inside the floating visual card */
  title: string
  /** Plain-English answer (1-2 concise sentences) */
  explanation: string
  /** Visual object rendered above the text to illustrate the concept */
  visual: WhyVisualId
  /** Short visual caption underneath the object */
  objectLabel: string
}

function VisualObject({ kind }: { kind: WhyVisualId }) {
  switch (kind) {
    case 'cloud-gaps':
      return (
        <svg className="why__svg" viewBox="0 0 320 132" role="img" aria-label="Drifting clouds with clear sky gaps letting a satellite see a fire below">
          <defs>
            <linearGradient id="whyRay" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#729c9e" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#f4ae52" stopOpacity="0.15" />
            </linearGradient>
          </defs>
          {/* Satellite */}
          <g transform="translate(160, 14)">
            <rect x="-18" y="-4" width="12" height="8" rx="1" fill="#729c9e" />
            <rect x="6" y="-4" width="12" height="8" rx="1" fill="#729c9e" />
            <rect x="-5" y="-5" width="10" height="10" rx="2" fill="#fef3e2" />
          </g>
          {/* Scan beam peeking through cloud gap */}
          <polygon points="160,22 132,110 188,110" fill="url(#whyRay)" className="why__beam" />
          {/* Left cloud */}
          <g className="why__cloud why__cloud--left">
            <path d="M22 68 C22 57 32 50 43 52 C48 40 66 38 75 48 C86 46 98 54 98 66 C98 75 91 80 82 80 L34 80 C26 80 22 75 22 68 Z" fill="#cfd8dc" fillOpacity="0.88" />
          </g>
          {/* Right cloud */}
          <g className="why__cloud why__cloud--right">
            <path d="M214 66 C214 55 225 48 236 51 C242 39 260 37 270 48 C282 47 294 55 294 67 C294 76 286 80 278 80 L226 80 C218 80 214 74 214 66 Z" fill="#cfd8dc" fillOpacity="0.88" />
          </g>
          {/* Gap label */}
          <text x="160" y="64" textAnchor="middle" fill="#fef3e2" fontSize="10" fontWeight="600" letterSpacing="1">CLEAR GAP</text>
          {/* Ground line */}
          <line x1="16" y1="112" x2="304" y2="112" stroke="rgba(254,243,226,0.3)" strokeWidth="1.5" />
          {/* Fire seen through gap */}
          <g transform="translate(160, 108)" className="why__flame">
            <path d="M0 -20 C6 -11 10 -6 8 0 C6 5 -6 5 -8 0 C-10 -6 -6 -11 0 -20 Z" fill="#f4ae52" />
            <path d="M0 -11 C3 -6 4 -3 3 0 C2 2 -2 2 -3 0 C-4 -3 -3 -6 0 -11 Z" fill="#fef3e2" />
          </g>
          {/* Hidden fire under left cloud */}
          <circle cx="62" cy="108" r="4.5" fill="#d4621a" opacity="0.75" />
          <text x="62" y="126" textAnchor="middle" fill="#e5d9bc" fontSize="10.5">Blocked (unseen)</text>
          <text x="160" y="126" textAnchor="middle" fill="#f4ae52" fontSize="10.5" fontWeight="600">Seen through gap</text>
          <text x="255" y="126" textAnchor="middle" fill="#e5d9bc" fontSize="10.5">Blocked (unseen)</text>
        </svg>
      )

    case 'cloud-hidden':
      return (
        <svg className="why__svg" viewBox="0 0 320 132" role="img" aria-label="Thick cloud hiding a real fire underneath while falsely stamped zero">
          {/* Cloud covering center */}
          <g className="why__cloud why__cloud--slow">
            <path d="M84 58 C84 44 98 35 113 38 C122 22 148 20 162 34 C178 24 204 30 212 46 C226 46 236 55 236 66 C236 77 226 83 214 83 L102 83 C91 83 84 73 84 58 Z" fill="#cfd8dc" fillOpacity="0.92" />
          </g>
          {/* Crossed-out 0 badge */}
          <g transform="translate(160, 56)">
            <circle r="15" fill="#18121e" stroke="#b9a7e8" strokeWidth="2" />
            <text x="0" y="5" textAnchor="middle" fill="#b9a7e8" fontSize="14" fontWeight="700">0?</text>
            <line x1="-11" y1="-11" x2="11" y2="11" stroke="#d4621a" strokeWidth="2.4" />
          </g>
          {/* Ground + hidden flames underneath */}
          <line x1="24" y1="112" x2="296" y2="112" stroke="rgba(254,243,226,0.3)" strokeWidth="1.5" />
          <g transform="translate(132, 108)" className="why__flame">
            <path d="M0 -18 C5 -10 8 -5 6 0 C4 4 -4 4 -6 0 C-8 -5 -5 -10 0 -18 Z" fill="#f4ae52" />
          </g>
          <g transform="translate(182, 108)" className="why__flame">
            <path d="M0 -15 C4 -8 7 -4 5 0 C3 3 -3 3 -5 0 C-7 -4 -4 -8 0 -15 Z" fill="#d4621a" />
          </g>
          <text x="160" y="126" textAnchor="middle" fill="#fef3e2" fontSize="10">Fire is still burning under the cloud</text>
        </svg>
      )

    case 'cloud-fraction':
      return (
        <svg className="why__svg" viewBox="0 0 320 132" role="img" aria-label="Counting only clear tiles instead of cloudy tiles">
          {/* 5 tiles: 3 clear (1 burning), 2 cloudy skipped */}
          {[0, 1, 2, 3, 4].map((i) => {
            const x = 34 + i * 52
            const cloudy = i >= 3
            const lit = i === 1
            return (
              <g key={i} transform={`translate(${x}, 24)`}>
                <rect
                  width="42"
                  height="42"
                  rx="4"
                  fill={cloudy ? 'rgba(207,216,220,0.22)' : lit ? 'rgba(244,174,82,0.28)' : 'rgba(114,156,158,0.16)'}
                  stroke={cloudy ? 'rgba(207,216,220,0.45)' : lit ? '#f4ae52' : '#729c9e'}
                  strokeDasharray={cloudy ? '4 3' : undefined}
                  strokeWidth="1.5"
                />
                {lit && <path d="M21 10 C25 17 28 22 26 27 C24 31 18 31 16 27 C14 22 17 17 21 10 Z" fill="#f4ae52" />}
                {cloudy && <text x="21" y="25" textAnchor="middle" fill="#cfd8dc" fontSize="10">CLOUD</text>}
                {!cloudy && !lit && <text x="21" y="25" textAnchor="middle" fill="#729c9e" fontSize="10">CLEAR</text>}
              </g>
            )
          })}
          {/* Bracket under clear tiles */}
          <path d="M34 74 L34 82 L180 82 L180 74" fill="none" stroke="#f4ae52" strokeWidth="1.5" />
          <text x="107" y="99" textAnchor="middle" fill="#f4ae52" fontSize="11" fontWeight="600">1 fire ÷ 3 clear tiles</text>
          <text x="242" y="99" textAnchor="middle" fill="rgba(254,243,226,0.6)" fontSize="10">2 cloudy set aside</text>
          <text x="160" y="122" textAnchor="middle" fill="#fef3e2" fontSize="10">Only seen sky enters the score</text>
        </svg>
      )

    case 'dual-lens':
      return (
        <svg className="why__svg" viewBox="0 0 320 132" role="img" aria-label="Coarse satellite tile versus sharp satellite tiles looking at the same flame">
          {/* Left: Coarse MODIS */}
          <rect x="34" y="22" width="84" height="68" rx="4" fill="rgba(244,174,82,0.12)" stroke="#f4ae52" strokeWidth="1.8" />
          <circle cx="76" cy="56" r="5" fill="#f4ae52" opacity="0.65" />
          <text x="76" y="106" textAnchor="middle" fill="#f4ae52" fontSize="10" fontWeight="600">Old eye (1 big tile)</text>
          <text x="76" y="120" textAnchor="middle" fill="rgba(254,243,226,0.7)" fontSize="9">Small fire gets lost</text>
          {/* VS */}
          <text x="160" y="60" textAnchor="middle" fill="rgba(254,243,226,0.55)" fontSize="11" fontWeight="700">VS</text>
          {/* Right: Fine VIIRS 3x3 */}
          <g transform="translate(202, 22)">
            {[0, 1, 2].map((r) =>
              [0, 1, 2].map((c) => {
                const hit = r === 1 && c === 1
                return (
                  <rect
                    key={`${r}-${c}`}
                    x={c * 28}
                    y={r * 22.6}
                    width="26"
                    height="20.6"
                    rx="2"
                    fill={hit ? 'rgba(114,156,158,0.45)' : 'rgba(114,156,158,0.1)'}
                    stroke="#729c9e"
                    strokeWidth={hit ? '2' : '1'}
                  />
                )
              }),
            )}
            <circle cx="41" cy="33" r="5" fill="#f4ae52" className="why__pulse" />
          </g>
          <text x="244" y="106" textAnchor="middle" fill="#8cc9cc" fontSize="10" fontWeight="600">New eye (smaller tiles)</text>
          <text x="244" y="120" textAnchor="middle" fill="rgba(254,243,226,0.7)" fontSize="9">Spots the exact same flame</text>
        </svg>
      )

    case 'big-tile':
      return (
        <svg className="why__svg" viewBox="0 0 320 132" role="img" aria-label="Small flame inside a large 1 kilometer satellite pixel">
          <rect x="108" y="14" width="104" height="82" rx="4" fill="rgba(244,174,82,0.08)" stroke="#f4ae52" strokeWidth="1.8" strokeDasharray="5 4" />
          <text x="160" y="30" textAnchor="middle" fill="rgba(254,243,226,0.65)" fontSize="10">1 km × 1 km tile</text>
          <g transform="translate(174, 72)" className="why__flame">
            <path d="M0 -14 C4 -8 6 -4 5 0 C3 3 -3 3 -5 0 C-6 -4 -4 -8 0 -14 Z" fill="#f4ae52" />
          </g>
          <text x="160" y="114" textAnchor="middle" fill="#fef3e2" fontSize="10.5">Cool forest fills 99% of the box — average looks cold</text>
        </svg>
      )

    case 'grid-rulers':
      return (
        <svg className="why__svg" viewBox="0 0 320 132" role="img" aria-label="Two rulers measuring the exact same bar with different units">
          {/* Bar being measured */}
          <rect x="44" y="24" width="232" height="16" rx="3" fill="rgba(244,174,82,0.28)" stroke="#f4ae52" strokeWidth="1.5" />
          <text x="160" y="36" textAnchor="middle" fill="#fef3e2" fontSize="10" fontWeight="600">EXACT SAME BURNING GROUND</text>
          {/* Ruler 1: coarse */}
          <line x1="44" y1="62" x2="276" y2="62" stroke="#f4ae52" strokeWidth="2" />
          {[0, 1, 2].map((i) => <line key={i} x1={44 + i * 116} y1="55" x2={44 + i * 116} y2="69" stroke="#f4ae52" strokeWidth="2" />)}
          <text x="160" y="79" textAnchor="middle" fill="#f4ae52" fontSize="10">Coarse ruler: 2 units</text>
          {/* Ruler 2: fine */}
          <line x1="44" y1="98" x2="276" y2="98" stroke="#8cc9cc" strokeWidth="2" />
          {[0, 1, 2, 3, 4, 5, 6].map((i) => <line key={i} x1={44 + i * 38.6} y1="92" x2={44 + i * 38.6} y2="104" stroke="#8cc9cc" strokeWidth="1.6" />)}
          <text x="160" y="120" textAnchor="middle" fill="#8cc9cc" fontSize="10">Fine ruler: 6 units — bigger number, same length</text>
        </svg>
      )

    case 'double-handover':
    case 'seam-jump':
      return (
        <svg className="why__svg" viewBox="0 0 320 132" role="img" aria-label="Chart jumping vertically in 2012 right when the newer satellite turns on">
          {/* Axes */}
          <line x1="32" y1="100" x2="294" y2="100" stroke="rgba(254,243,226,0.35)" strokeWidth="1.2" />
          {/* 2012 vertical seam */}
          <line x1="160" y1="16" x2="160" y2="102" stroke="#fef3e2" strokeWidth="1.4" strokeDasharray="4 4" />
          <text x="160" y="116" textAnchor="middle" fill="#fef3e2" fontSize="10" fontWeight="700">2012: Satellite Switch</text>
          {/* Old eye MODIS stays flat */}
          <polyline points="42,76 80,72 118,78 160,74" fill="none" stroke="#f4ae52" strokeWidth="2.6" />
          <polyline points="160,74 202,72 244,76 284,73" fill="none" stroke="#f4ae52" strokeWidth="2" strokeDasharray="4 3" />
          <text x="242" y="90" textAnchor="middle" fill="#f4ae52" fontSize="9.5">Old eye: flat</text>
          {/* Jump arrow */}
          <line x1="160" y1="72" x2="160" y2="34" stroke="#d4621a" strokeWidth="2.4" className="why__pulse" />
          <polygon points="160,28 155,37 165,37" fill="#d4621a" />
          {/* New eye VIIRS starts higher */}
          <polyline points="160,34 202,30 244,35 284,31" fill="none" stroke="#8cc9cc" strokeWidth="2.6" />
          <text x="236" y="23" textAnchor="middle" fill="#8cc9cc" fontSize="9.5" fontWeight="600">New eye starts higher</text>
          <text x="92" y="64" textAnchor="middle" fill="#f4ae52" fontSize="9.5">Old eye</text>
        </svg>
      )

    case 'real-vs-seam':
      return (
        <svg className="why__svg" viewBox="0 0 320 132" role="img" aria-label="Comparing a real fire surge where both satellites rise versus a fake seam jump">
          {/* Left: Real rise */}
          <rect x="18" y="16" width="134" height="86" rx="4" fill="rgba(114,156,158,0.08)" stroke="rgba(254,243,226,0.2)" />
          <text x="85" y="31" textAnchor="middle" fill="#fef3e2" fontSize="10" fontWeight="600">REAL FIRE SURGE</text>
          <polyline points="32,82 70,78 106,52 138,44" fill="none" stroke="#f4ae52" strokeWidth="2.2" />
          <polyline points="70,66 106,40 138,32" fill="none" stroke="#8cc9cc" strokeWidth="2.2" />
          <text x="85" y="117" textAnchor="middle" fill="#8cc9cc" fontSize="9.5">Both eyes climb together</text>

          {/* Right: Fake seam */}
          <rect x="168" y="16" width="134" height="86" rx="4" fill="rgba(212,98,26,0.08)" stroke="rgba(212,98,26,0.35)" />
          <text x="235" y="31" textAnchor="middle" fill="#f4ae52" fontSize="10" fontWeight="600">CAMERA SWITCH</text>
          <polyline points="182,80 220,79 258,81 288,78" fill="none" stroke="#f4ae52" strokeWidth="2.2" />
          <polyline points="220,44 258,45 288,42" fill="none" stroke="#8cc9cc" strokeWidth="2.2" />
          <line x1="220" y1="79" x2="220" y2="44" stroke="#d4621a" strokeWidth="2" strokeDasharray="3 2" />
          <text x="235" y="117" textAnchor="middle" fill="#f4ae52" fontSize="9.5">Only the handoff steps up</text>
        </svg>
      )

    case 'overlap-bridge':
      return (
        <svg className="why__svg" viewBox="0 0 320 132" role="img" aria-label="Overlap years bridge used to test the correction before trusting it">
          {/* Overlap highlight band */}
          <rect x="108" y="16" width="104" height="84" fill="rgba(244,174,82,0.14)" stroke="#f4ae52" strokeDasharray="4 3" />
          <text x="160" y="30" textAnchor="middle" fill="#f4ae52" fontSize="9.5" fontWeight="700">BOTH EYES FLYING</text>
          {/* Two lines aligning */}
          <polyline points="34,76 108,74 160,64 212,70" fill="none" stroke="#f4ae52" strokeWidth="2.4" />
          <polyline points="108,42 160,34 212,39" fill="none" stroke="#8cc9cc" strokeWidth="1.6" strokeDasharray="4 3" />
          <polyline points="108,72 160,62 212,68 286,58" fill="none" stroke="#8cc9cc" strokeWidth="2.6" />
          <text x="160" y="116" textAnchor="middle" fill="#fef3e2" fontSize="10">We test the fix during overlap years first</text>
        </svg>
      )

    case 'verdict-scale':
      return (
        <svg className="why__svg" viewBox="0 0 320 132" role="img" aria-label="Balance scale showing honest uncertainty when two fixes disagree">
          {/* Fulcrum */}
          <polygon points="160,94 146,112 174,112" fill="#f4ae52" />
          {/* Tilting beam */}
          <g className="why__tilt">
            <line x1="76" y1="62" x2="244" y2="62" stroke="#fef3e2" strokeWidth="2.4" />
            <circle cx="76" cy="62" r="16" fill="rgba(244,174,82,0.18)" stroke="#f4ae52" strokeWidth="1.6" />
            <text x="76" y="66" textAnchor="middle" fill="#f4ae52" fontSize="10" fontWeight="700">FIX A</text>
            <circle cx="244" cy="62" r="16" fill="rgba(114,156,158,0.22)" stroke="#8cc9cc" strokeWidth="1.6" />
            <text x="244" y="66" textAnchor="middle" fill="#8cc9cc" fontSize="10" fontWeight="700">FIX B</text>
          </g>
          <text x="160" y="28" textAnchor="middle" fill="#fef3e2" fontSize="11" fontWeight="600">Disagree? We say &ldquo;Cannot tell&rdquo;</text>
          <text x="160" y="126" textAnchor="middle" fill="rgba(254,243,226,0.72)" fontSize="9.5">Honest uncertainty beats a wrong headline</text>
        </svg>
      )

    case 'new-satellite':
      return (
        <svg className="why__svg" viewBox="0 0 320 132" role="img" aria-label="Retired satellite passing orbit to a new satellite that must pass a test gate">
          {/* Orbit arc */}
          <path d="M28 84 Q160 22 292 84" fill="none" stroke="rgba(254,243,226,0.28)" strokeWidth="1.5" strokeDasharray="5 5" />
          {/* Retired Suomi NPP */}
          <g transform="translate(76, 62)" opacity="0.55">
            <rect x="-14" y="-6" width="28" height="12" rx="2" fill="#729c9e" />
            <text x="0" y="24" textAnchor="middle" fill="rgba(254,243,226,0.75)" fontSize="9.5">Old satellite</text>
            <text x="0" y="36" textAnchor="middle" fill="#d4621a" fontSize="9">Retired</text>
          </g>
          {/* Check gate */}
          <g transform="translate(160, 48)">
            <rect x="-24" y="-14" width="48" height="28" rx="4" fill="#181b1e" stroke="#f4ae52" strokeWidth="1.8" />
            <text x="0" y="4" textAnchor="middle" fill="#f4ae52" fontSize="10" fontWeight="700">TEST</text>
          </g>
          {/* New NOAA-20 / 21 */}
          <g transform="translate(246, 62)" className="why__pulse">
            <rect x="-16" y="-7" width="32" height="14" rx="2" fill="#f4ae52" />
            <text x="0" y="24" textAnchor="middle" fill="#fef3e2" fontSize="9.5" fontWeight="600">New satellite</text>
            <text x="0" y="36" textAnchor="middle" fill="#8cc9cc" fontSize="9">Must earn trust</text>
          </g>
          <text x="160" y="120" textAnchor="middle" fill="#fef3e2" fontSize="10">Every new sensor passes its own overlap test</text>
        </svg>
      )
  }
}

export default function WhyPopover({ card, onClose }: { card: WhyCard; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose])

  return (
    <div className="why" role="dialog" aria-modal="false" aria-labelledby="why-title">
      <div className="why__head">
        <span className="why__badge">{card.objectLabel}</span>
        <button type="button" className="why__close" onClick={onClose} aria-label="Close explanation">
          Close <span aria-hidden="true">✕</span>
        </button>
      </div>
      <div className="why__stage">
        <VisualObject kind={card.visual} />
      </div>
      <h3 id="why-title" className="why__title">{card.title}</h3>
      <p className="why__body">{card.explanation}</p>
    </div>
  )
}
