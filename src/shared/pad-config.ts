import { locale, t } from './i18n.ts'

/** Configuración del mando: qué botón hace cada cosa en Okio y con qué combo se cierra un juego. */

export type PadAction = 'accept' | 'back' | 'details' | 'search' | 'prev' | 'next' | 'random'

export interface PadConfig {
  /** Botón físico (posición en la distribución estándar del navegador) de cada acción. */
  map: Record<PadAction, number>
  /** Los dos botones que, mantenidos a la vez, piden cerrar el juego. */
  stop: [number, number]
  stopHoldMs: number
}

/** Acciones en el orden en que se muestran. `slot` es el botón que las hace de fábrica. */
export const PAD_ACTIONS: { id: PadAction; label: string; slot: number }[] = [
  { id: 'accept', label: t('Aceptar'), slot: 0 },
  { id: 'back', label: t('Atrás'), slot: 1 },
  { id: 'details', label: t('Ver la ficha'), slot: 2 },
  { id: 'search', label: t('Buscar'), slot: 3 },
  { id: 'prev', label: t('Sección anterior'), slot: 4 },
  { id: 'next', label: t('Sección siguiente'), slot: 5 },
  { id: 'random', label: t('Juego al azar'), slot: 10 }
]

export const PAD_BUTTONS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L3', 'R3', '↑', '↓', '←', '→', t('Guía')]

/** Botones que se pueden asignar: todos menos la cruceta y el de guía. */
const ASSIGNABLE = 12
/** Para cerrar el juego valen los que están en el mismo sitio en todos los mandos (no A/B/X/Y). */
export const STOP_BUTTONS = [4, 5, 6, 7, 8, 9, 10, 11]
export const STOP_HOLDS = [500, 1000, 1500, 2000, 3000]

export function isAssignable(button: unknown): button is number {
  return Number.isInteger(button) && (button as number) >= 0 && (button as number) < ASSIGNABLE
}

export function defaultPadConfig(): PadConfig {
  return {
    map: Object.fromEntries(PAD_ACTIONS.map((a) => [a.id, a.slot])) as Record<PadAction, number>,
    stop: [8, 9],
    stopHoldMs: 1500
  }
}

/** Lo guardado en disco o enviado por la interfaz, ya validado; lo que no sirva vuelve a lo de fábrica. */
export function normalizePadConfig(raw: unknown): PadConfig {
  const def = defaultPadConfig()
  if (!raw || typeof raw !== 'object') return def
  const r = raw as Partial<PadConfig>
  const map = PAD_ACTIONS.map((a) => r.map?.[a.id])
  if (map.every(isAssignable) && new Set(map).size === map.length) PAD_ACTIONS.forEach((a, i) => (def.map[a.id] = map[i] as number))
  if (Array.isArray(r.stop) && r.stop.length === 2 && r.stop.every((b) => STOP_BUTTONS.includes(b)) && r.stop[0] !== r.stop[1])
    def.stop = [r.stop[0], r.stop[1]]
  if (STOP_HOLDS.includes(r.stopHoldMs as number)) def.stopHoldMs = r.stopHoldMs as number
  return def
}

/** Asigna un botón a una acción; si ya lo usaba otra, se los intercambian. */
export function assignButton(map: PadConfig['map'], action: PadAction, button: number): PadConfig['map'] {
  if (!isAssignable(button)) return map
  const next = { ...map }
  const other = PAD_ACTIONS.find((a) => a.id !== action && map[a.id] === button)
  if (other) next[other.id] = map[action]
  next[action] = button
  return next
}

/**
 * Para cada botón «de fábrica» (el que espera el código), de qué botón físico se lee.
 * Los que no tienen acción se quedan en su sitio, o con lo que quede libre.
 */
export function buttonOrder(map: PadConfig['map']): number[] {
  const order: number[] = Array.from({ length: PAD_BUTTONS.length }, () => -1)
  const free = new Set(order.map((_, i) => i))
  for (const a of PAD_ACTIONS) {
    order[a.slot] = map[a.id]
    free.delete(map[a.id])
  }
  for (let i = 0; i < order.length; i++) if (order[i] < 0 && free.delete(i)) order[i] = i
  for (let i = 0; i < order.length; i++)
    if (order[i] < 0) {
      const b = [...free][0]
      free.delete(b)
      order[i] = b
    }
  return order
}

/** «1,5 s» */
export function holdText(ms: number): string {
  return `${(ms / 1000).toLocaleString(locale())} s`
}
