/** Estado del combo Back + Start sostenido para salir del juego en modo móvil. */
export interface ChordState {
  /** Si el combo estaba pulsado en la última lectura. */
  both: boolean
  /** Momento (ms) en que empezó a estar pulsado. */
  since: number
  /** Si ya avisó en esta pulsación (hay que soltar para que vuelva a dispararse). */
  fired: boolean
}

export function newChordState(): ChordState {
  return { both: false, since: 0, fired: false }
}

/**
 * Avanza el detector con la lectura de botones actual. Devuelve si hay que disparar
 * la salida: llevar holdMs con Back y Start pulsados a la vez (solo una vez por pulsación).
 */
export function chordHold(
  state: ChordState,
  back: boolean,
  start: boolean,
  now: number,
  holdMs = 1500
): { state: ChordState; fire: boolean } {
  const both = back && start
  if (!both) return { state: { both: false, since: 0, fired: false }, fire: false }
  const since = state.both ? state.since : now
  if (!state.fired && now - since >= holdMs) return { state: { both: true, since, fired: true }, fire: true }
  return { state: { both: true, since, fired: state.fired }, fire: false }
}
