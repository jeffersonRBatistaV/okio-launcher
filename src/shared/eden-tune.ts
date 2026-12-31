import { t } from './i18n.ts'

/**
 * Configuración recomendada de Eden según la gráfica y la pantalla. Prioridad: que los juegos vayan
 * fluidos; la resolución solo sube si la gráfica va sobrada. Todo puro, sin Electron ni disco.
 */

export interface Gpu {
  name: string
  /** Memoria dedicada en bytes; null si no se sabe. */
  vram: number | null
}

/** 1 = básica (integradas antiguas), 2 = modesta, 3 = media, 4 = alta. */
export type GpuTier = 1 | 2 | 3 | 4

export type TuneKey = 'resolution_setup' | 'use_docked_mode' | 'scaling_filter' | 'gpu_accuracy' | 'use_asynchronous_shaders' | 'use_vsync'
export type TuneValues = Record<TuneKey, string>

export interface TuneRow {
  key: TuneKey
  from: string
  to: string
}

export interface EdenTunePlan {
  /** Por qué no se puede optimizar ahora; sin error, el resto vale. */
  error?: string
  gpu: string | null
  /** Solo los ajustes que cambian. */
  rows: TuneRow[]
  canUndo: boolean
}

/** Por qué se ofrece sin que el usuario lo pida. */
export type TuneReason = 'installed' | 'gpu'

const GB = 1024 ** 3

/** Nivel de la gráfica por su nombre; si no se reconoce, por su memoria y a la baja. */
export function gpuTier(gpu: Gpu): GpuTier {
  const n = gpu.name.replace(/\((?:R|TM|C)\)/gi, ' ').replace(/\s+/g, ' ')
  let m: RegExpExecArray | null

  // NVIDIA GeForce RTX: generación + clase (30 60).
  if ((m = /\bRTX (\d{2})(50|60|70|80|90)\b/i.exec(n))) {
    const gen = Number(m[1])
    const cls = Number(m[2])
    if (gen <= 20) return cls >= 80 ? 4 : cls >= 60 ? 3 : 2
    return cls >= 70 ? 4 : 3
  }
  // NVIDIA RTX profesional: Quadro RTX 4000, RTX A2000, RTX 4000 Ada.
  if ((m = /\bRTX A?(\d{3,4})\b/i.exec(n))) return Number(m[1]) >= 4000 ? 4 : Number(m[1]) >= 2000 ? 3 : 2
  if ((m = /\bGTX (\d{3,4})/i.exec(n))) {
    const v = Number(m[1])
    if (v >= 1000) return v >= 1660 || (v >= 1060 && v < 1600) ? 3 : 2
    if (v >= 900) return v >= 970 ? 3 : 2
    return v >= 770 && v < 800 ? 2 : 1
  }
  if ((m = /\bMX ?(\d{3})\b/i.exec(n))) return Number(m[1]) >= 450 ? 2 : 1
  if (/\bGT \d{3,4}/i.test(n)) return 1
  if ((m = /\b(?:Quadro|NVIDIA) T(\d{3,4})\b/i.exec(n))) return Number(m[1]) >= 600 ? 2 : 1
  if ((m = /\bQuadro P(\d{3,4})\b/i.exec(n))) return Number(m[1]) >= 3000 ? 3 : Number(m[1]) >= 1000 ? 2 : 1
  if ((m = /\bQuadro [KM](\d{3,4})/i.exec(n))) return Number(m[1]) >= 4000 ? 2 : 1

  // AMD
  if ((m = /\bRX (\d{4})/i.exec(n))) {
    const v = Number(m[1])
    if (v >= 9000) return v >= 9070 ? 4 : 3
    const cls = v % 1000
    if (v < 6000) return cls >= 600 ? 3 : 2
    return cls >= 700 ? 4 : cls >= 600 ? 3 : 2
  }
  if (/\bVega (56|64)\b|\bRadeon VII\b/i.test(n)) return 3
  if ((m = /\bRX (\d{3})\b/i.exec(n))) {
    const cls = Number(m[1]) % 100
    return cls >= 70 ? 3 : cls >= 60 ? 2 : 1
  }
  if ((m = /\bPro W\d(\d)00/i.exec(n))) return Number(m[1]) >= 8 ? 4 : Number(m[1]) >= 6 ? 3 : 2
  if (/\bRadeon 80[4-6]0S\b/i.test(n)) return 3
  if ((m = /\bRadeon (\d{3})M\b/i.exec(n))) return Number(m[1]) >= 680 && Number(m[1]) !== 740 ? 2 : 1
  if (/\bRadeon (?:Vega |RX Vega )?(?:\d{1,2} )?Graphics\b/i.test(n)) return 1

  // Intel
  if ((m = /\bArc ([AB])(\d{3})/i.exec(n))) return Number(m[2]) >= (m[1].toUpperCase() === 'B' ? 500 : 580) ? 3 : 2
  if (/\bArc\b/i.test(n) || /\bIris Xe\b/i.test(n)) return 2
  if (/\b(?:UHD|HD|Iris)\b/i.test(n)) return 1

  const vram = gpu.vram ?? 0
  return vram >= 11.5 * GB ? 3 : vram >= 3.5 * GB ? 2 : 1
}

/** Pantallas virtuales y controladores de emergencia: no sirven para jugar. */
function isRealGpu(g: Gpu): boolean {
  return /nvidia|geforce|quadro|\bRTX\b|\bGTX\b|\bamd\b|radeon|intel|\barc\b|adreno|qualcomm/i.test(g.name)
}

/**
 * La gráfica que usa Eden. Su índice `vulkan_device` cuenta en este orden (vulkan_wrapper.cpp):
 * marca (NVIDIA, AMD, Intel, resto), dedicadas antes que integradas y nombre de la Z a la A.
 */
export function edenGpu(gpus: Gpu[], index = 0): Gpu | null {
  const vendor = (g: Gpu) => (/nvidia|geforce|quadro/i.test(g.name) ? 0 : /\bamd\b|radeon/i.test(g.name) ? 1 : /intel/i.test(g.name) ? 2 : 3)
  const integrated = (g: Gpu) =>
    /\b(?:UHD|HD|Iris)\b|Radeon(?:\(TM\))? (?:(?:RX )?Vega )?(?:\d{1,2} )?Graphics|Radeon(?:\(TM\))? (?:\d{3}M|80\d0S)\b|Arc(?:\(TM\))? (?:Graphics|\d{3}[VT])/i.test(g.name) ? 1 : 0
  const list = gpus
    .filter(isRealGpu)
    .sort((a, b) => vendor(a) - vendor(b) || integrated(a) - integrated(b) || (a.name < b.name ? 1 : a.name > b.name ? -1 : 0))
  return list[index] ?? list[0] ?? null
}

/** Valores de fábrica de Eden en PC, desde la v0.0.4. */
export const EDEN_DEFAULTS: TuneValues = {
  resolution_setup: '3',
  use_docked_mode: '1',
  scaling_filter: '1',
  gpu_accuracy: '1',
  use_asynchronous_shaders: 'false',
  use_vsync: '2'
}

/** Resolución → multiplicador (enum ResolutionSetup de Eden). */
const SCALES: Record<string, number> = { 0: 0.25, 1: 0.5, 2: 0.75, 3: 1, 4: 1.25, 5: 1.5, 6: 2, 7: 3, 8: 4, 9: 5, 10: 6, 11: 7, 12: 8 }

/** La receta. screenHeight, en píxeles físicos. */
export function recommend(tier: GpuTier, screenHeight: number): TuneValues {
  const docked = tier >= 3
  const resolution = tier === 1 ? '2' : tier === 4 && screenHeight > 1200 ? '6' : '3'
  const rendered = (docked ? 1080 : 720) * SCALES[resolution]
  return {
    resolution_setup: resolution,
    use_docked_mode: docked ? '1' : '0',
    // FSR solo si hay que ampliar la imagen para llenar la pantalla.
    scaling_filter: rendered < screenHeight ? '6' : '1',
    gpu_accuracy: tier <= 2 ? '0' : '1',
    use_asynchronous_shaders: 'true',
    use_vsync: '2'
  }
}

export function tuneName(key: TuneKey): string {
  switch (key) {
    case 'resolution_setup':
      return t('Resolución')
    case 'use_docked_mode':
      return t('Modo de la consola')
    case 'scaling_filter':
      return t('Ajuste a la pantalla')
    case 'gpu_accuracy':
      return t('Precisión de los gráficos')
    case 'use_asynchronous_shaders':
      return t('Preparar efectos en segundo plano')
    case 'use_vsync':
      return t('Sincronización con la pantalla')
  }
}

/** Qué se nota al cambiarlo, para quien no sabe de emuladores. */
export function tuneHelp(key: TuneKey): string {
  switch (key) {
    case 'resolution_setup':
      return t('Más resolución se ve más nítida, pero exige más a la gráfica.')
    case 'use_docked_mode':
      return t('En portátil los juegos van más ligeros; en TV se ven mejor. Algunos juegos cambian qué mandos aceptan.')
    case 'scaling_filter':
      return t('Cómo se amplía la imagen para llenar la pantalla.')
    case 'gpu_accuracy':
      return t('Rápida da más fluidez; algún efecto puede verse mal en ciertos juegos.')
    case 'use_asynchronous_shaders':
      return t('Menos tirones; algún objeto puede tardar un instante en aparecer.')
    case 'use_vsync':
      return t('Evita que la imagen se vea cortada al moverse.')
  }
}

export function tuneValue(key: TuneKey, value: string): string {
  const pick = (names: string[]) => names[Number(value)] ?? value
  switch (key) {
    case 'resolution_setup': {
      const s = SCALES[value]
      return s === undefined ? value : s === 1 ? t('Original de Switch') : `${s}x`
    }
    case 'use_docked_mode':
      return pick([t('Portátil'), t('TV')])
    case 'scaling_filter':
      return pick([t('Sin suavizar'), t('Normal'), 'Bicubic', 'Gaussian', 'Lanczos', 'ScaleForce', t('Nítido (FSR)'), 'Area', 'Zero-Tangent', 'B-Spline', 'Mitchell', 'Spline-1', 'MMPX'])
    case 'gpu_accuracy':
      return pick([t('Rápida'), t('Equilibrada'), t('Precisa')])
    case 'use_asynchronous_shaders':
      return value === 'true' ? t('Sí') : t('No')
    case 'use_vsync':
      return pick([t('Desactivada'), 'Mailbox', t('Activada'), t('Relajada')])
  }
}
