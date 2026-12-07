/** Earth texture size: 1024 px on small screens or low-end devices, 2048 px otherwise. */
export const TEX = typeof window !== 'undefined' && (window.innerWidth < 900 || (navigator.hardwareConcurrency ?? 8) <= 4) ? 1024 : 2048
export const tex = (name: 'earth_atmos' | 'earth_lights' | 'earth_specular') => `/tex/${name}_${TEX}.webp`
