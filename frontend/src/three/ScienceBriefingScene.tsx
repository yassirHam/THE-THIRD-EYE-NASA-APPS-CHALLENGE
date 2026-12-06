import { Suspense, useMemo, useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import Globe from './Globe'
import ThirdEye from './ThirdEye'
import Satellite from './Satellite'
import { Stars } from './Atmosphere'
import Effects, { type FocusState } from './Effects'
import Lights from './Lights'
import { scienceFilm } from './state'
import { prefersReducedMotion } from '../lib/random'
import { canvasDpr, isLowPowerDevice } from '../lib/perf'

const SPACE_BG = new THREE.Color('#030405')
const SPACE_FOG = new THREE.Color('#0d0907')

function CalibrationRings() {
  const grp = useRef<THREE.Group>(null)
  const r1 = useRef<THREE.Mesh>(null)
  const r2 = useRef<THREE.Mesh>(null)
  const r3 = useRef<THREE.Mesh>(null)
  const m1 = useRef<THREE.MeshBasicMaterial>(null)
  const m2 = useRef<THREE.MeshBasicMaterial>(null)
  const m3 = useRef<THREE.MeshBasicMaterial>(null)

  useFrame(({ clock }) => {
    const w = scienceFilm.ringsW
    if (!grp.current) return
    grp.current.visible = w > 0.02
    if (!grp.current.visible) return
    const t = clock.elapsedTime
    grp.current.position.set(scienceFilm.globeX, -0.05 - scienceFilm.rise * 2.1, 0)
    if (r1.current) r1.current.rotation.set(1.18, 0.25, t * 0.14)
    if (r2.current) r2.current.rotation.set(1.32, -0.35, -t * 0.19)
    if (r3.current) r3.current.rotation.set(Math.PI / 2, 0.12, t * 0.08)
    if (m1.current) m1.current.opacity = 0.42 * w
    if (m2.current) m2.current.opacity = 0.38 * w
    if (m3.current) m3.current.opacity = 0.28 * w
  })

  return (
    <group ref={grp}>
      {/* MODIS 2016-2018 overlap ring (amber) */}
      <mesh ref={r1}>
        <torusGeometry args={[2.82, 0.012, 10, 128]} />
        <meshBasicMaterial ref={m1} color="#e5a43b" transparent opacity={0} depthWrite={false} />
      </mesh>
      {/* VIIRS / Residual AI ring (blue) */}
      <mesh ref={r2}>
        <torusGeometry args={[3.04, 0.012, 10, 128]} />
        <meshBasicMaterial ref={m2} color="#4ea8ff" transparent opacity={0} depthWrite={false} />
      </mesh>
      {/* Sealed holdout outer gate ring (ivory) */}
      <mesh ref={r3}>
        <torusGeometry args={[3.32, 0.009, 10, 128]} />
        <meshBasicMaterial ref={m3} color="#e5d9bc" transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  )
}

function DualOrbiters() {
  const modis = useRef<THREE.Group>(null)
  const viirs = useRef<THREE.Group>(null)

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const gx = scienceFilm.globeX
    const gy = -scienceFilm.rise * 2.1
    if (modis.current) {
      const w = scienceFilm.modisW
      modis.current.visible = w > 0.03
      modis.current.scale.setScalar(0.76 * THREE.MathUtils.smoothstep(w, 0, 1))
      modis.current.position.set(gx + 2.05 + Math.cos(t * 0.35) * 0.25, gy + 1.55 + Math.sin(t * 0.6) * 0.08, 1.35)
      modis.current.rotation.set(0.32, -0.55 + Math.sin(t * 0.28) * 0.08, 0.08)
    }
    if (viirs.current) {
      const w = scienceFilm.viirsW
      viirs.current.visible = w > 0.03
      viirs.current.scale.setScalar(0.76 * THREE.MathUtils.smoothstep(w, 0, 1))
      viirs.current.position.set(gx - 1.95 + Math.sin(t * 0.35) * 0.22, gy + 1.35 + Math.cos(t * 0.55) * 0.08, 1.45)
      viirs.current.rotation.set(0.28, 0.52 + Math.cos(t * 0.25) * 0.08, -0.08)
    }
  })

  return (
    <>
      <Satellite ref={modis} tone="modis" />
      <Satellite ref={viirs} tone="viirs" />
    </>
  )
}

function ObservatoryStage({ focus }: { focus: FocusState }) {
  const earth = useRef<THREE.Group>(null)
  const eyeGroup = useRef<THREE.Group>(null)
  const fires = useRef({ modis: 1, viirs: 1 })
  const eye = useRef({ eyeOpen: 0 })
  const reduced = useMemo(prefersReducedMotion, [])

  useFrame((st) => {
    const fog = st.scene.fog as THREE.Fog | null
    if (fog) {
      fog.color.copy(SPACE_FOG)
      fog.near = 9
      fog.far = 42
    }
    if (st.scene.background instanceof THREE.Color) st.scene.background.copy(SPACE_BG)

    const portrait = st.size.width < st.size.height
    const gx = portrait ? 0 : scienceFilm.globeX
    const gy = portrait ? 0.9 - scienceFilm.rise * 2.2 : -0.15 - scienceFilm.rise * 2.25
    const sc = (portrait ? 0.72 : 0.98) * scienceFilm.globeScale

    if (earth.current) {
      earth.current.position.set(gx, gy, 0)
      earth.current.scale.setScalar(sc)
    }

    if (eyeGroup.current) {
      // Show the large centerpiece 3D Third Eye only on Beat 6 finale, fully visible and interactive
      eyeGroup.current.visible = scienceFilm.rise > 0.05
      const ey = portrait ? 1.15 : 0.95
      const esc = portrait ? 0.56 : 0.88
      eyeGroup.current.position.set(0, ey, 0.3)
      eyeGroup.current.scale.setScalar(esc * scienceFilm.rise)
      eye.current.eyeOpen = scienceFilm.eyeOpen
    }

    fires.current.modis = scienceFilm.fireModis
    fires.current.viirs = scienceFilm.fireViirs

    const cam = st.camera
    const t = reduced ? 0 : st.clock.elapsedTime
    cam.position.set(Math.sin(t * 0.14) * 0.18, 0.15 + scienceFilm.rise * 0.55, portrait ? 9.8 : 8.4)
    cam.lookAt(0, scienceFilm.rise * 0.45, 0)

    focus.target.set(gx, gy, 0)
    focus.bokeh = 1.6
  })

  const lowPower = useMemo(isLowPowerDevice, [])

  return (
    <>
      <Stars count={lowPower ? 750 : 1400} radius={26} />
      <group ref={earth}>
        <Globe radius={2.25} fires={fires.current} spin={0.03} />
      </group>
      <CalibrationRings />
      <DualOrbiters />
      <group ref={eyeGroup} visible={false}>
        <ThirdEye source={eye.current} size={4.2} follow />
      </group>
    </>
  )
}

/** Compact interactive 3D Third Eye badge for the top-left Science Briefing crest. */
export function BrandThirdEye() {
  const dpr = useMemo(() => canvasDpr(1.5), [])
  return (
    <Canvas
      dpr={dpr}
      camera={{ fov: 34, near: 0.1, far: 40, position: [0, 0, 5.2] }}
      gl={{ alpha: true, antialias: true, powerPreference: 'high-performance' }}
    >
      <ambientLight intensity={0.85} />
      <directionalLight position={[-3, 4, 5]} intensity={1.8} color="#ffe0b5" />
      <directionalLight position={[3, -2, 3]} intensity={0.7} color="#7db8e8" />
      <Suspense fallback={null}>
        <ThirdEye open={1} reveal={1} size={2.75} follow />
      </Suspense>
    </Canvas>
  )
}

export default function ScienceBriefingScene() {
  const focus = useMemo<FocusState>(() => ({ target: new THREE.Vector3(0, 0, 0), range: 3, bokeh: 0 }), [])
  const dpr = useMemo(() => canvasDpr(1.4), [])
  return (
    <div className="sfilm__stage" aria-hidden="true">
      <Canvas
        dpr={dpr}
        camera={{ fov: 36, near: 0.1, far: 120, position: [0, 0.15, 8.4] }}
        gl={{ antialias: false, powerPreference: 'high-performance' }}
      >
        <color attach="background" args={['#030405']} />
        <fog attach="fog" args={['#0d0907', 9, 42]} />
        <Lights />
        <Suspense fallback={null}>
          <ObservatoryStage focus={focus} />
          <Effects focus={focus} />
        </Suspense>
      </Canvas>
    </div>
  )
}
