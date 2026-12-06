/** Hardware + WebGL GPU tier detection to keep 3D scenes smooth on Edge and integrated GPUs. */

let cachedLowPower: boolean | null = null
let cachedConstrainedGpu: boolean | null = null

export function isLowPowerDevice(): boolean {
  if (cachedLowPower !== null) return cachedLowPower
  if (typeof navigator === 'undefined') return false
  const cores = navigator.hardwareConcurrency ?? 8
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  cachedLowPower = Boolean(reduced || cores <= 4 || mem <= 4)
  return cachedLowPower
}

function probeGpuRenderer(): string {
  if (typeof document === 'undefined') return ''
  try {
    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 1
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl')
    if (!gl) return 'none'
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const renderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '') : ''
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return renderer
  } catch {
    return ''
  }
}

/**
 * True when running on software WebGL, integrated GPUs, or Microsoft Edge without a confirmed
 * discrete GPU (Edge on Windows frequently binds WebGL to the power-saving integrated GPU).
 */
export function isConstrainedGpu(): boolean {
  if (cachedConstrainedGpu !== null) return cachedConstrainedGpu
  if (isLowPowerDevice()) {
    cachedConstrainedGpu = true
    return true
  }
  const renderer = probeGpuRenderer().toLowerCase()
  const isDiscrete = /(nvidia|geforce|rtx|gtx|quadro|radeon rx|radeon pro|arc a\d)/i.test(renderer)
  const isSoftwareOrIntegrated =
    !renderer ||
    /(swiftshader|basic render|warp|llvmpipe|mesa|intel|uhd|iris|hd graphics|radeon\(tm\) graphics|vega|mali|adreno|powervr)/i.test(
      renderer,
    )
  const isEdge = typeof navigator !== 'undefined' && /\bEdg\//.test(navigator.userAgent)
  cachedConstrainedGpu = isDiscrete ? false : Boolean(isSoftwareOrIntegrated || isEdge)
  return cachedConstrainedGpu
}

/** Adaptive DPR tuple for R3F <Canvas dpr={...}> — prevents 4K/150% DPI GPU overload on Edge & laptops. */
export function canvasDpr(maxHigh = 1.25): [number, number] {
  if (isConstrainedGpu()) return [0.75, 1]
  return [1, Math.min(maxHigh, 1.25)]
}

/** Lower DPR budget for full-screen procedural fragment shaders (Arrival film). */
export function arrivalDpr(): [number, number] {
  return isConstrainedGpu() ? [0.65, 0.85] : [0.85, 1]
}

/** Skip heavy multi-pass EffectComposer postprocessing on constrained/integrated GPUs. */
export function shouldSkipPostprocessing(): boolean {
  return isConstrainedGpu()
}
