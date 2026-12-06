/** Lightweight hardware-tier detection to keep WebGL scenes smooth on integrated/older GPUs. */

let cachedLowPower: boolean | null = null

export function isLowPowerDevice(): boolean {
  if (cachedLowPower !== null) return cachedLowPower
  if (typeof navigator === 'undefined') return false
  const cores = navigator.hardwareConcurrency ?? 8
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  cachedLowPower = Boolean(reduced || cores <= 4 || mem <= 4)
  return cachedLowPower
}

/** Adaptive DPR tuple for R3F <Canvas dpr={...}> — prevents 4K retina GPU overload on laptops. */
export function canvasDpr(maxHigh = 1.5): [number, number] {
  return isLowPowerDevice() ? [1, 1.15] : [1, maxHigh]
}
