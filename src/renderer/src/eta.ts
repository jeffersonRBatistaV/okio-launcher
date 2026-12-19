import { t } from '../../shared/i18n.ts'

/** Por debajo de esta velocidad (bytes/s) la descarga está parada y no se puede estimar nada. */
export const STALLED_SPEED = 1024
/** Más allá de esto la estimación no dice nada útil. */
const MAX_ETA_S = 48 * 3600

/** Tiempo restante aproximado, en texto corto. */
export function remainingText(p: { received: number; total: number | null; speed: number }): string | null {
  if (!p.total || p.received >= p.total) return null
  // La velocidad es una media que baja poco a poco: al pararse nunca llega a cero exacto.
  if (!(p.speed >= STALLED_SPEED)) return t('Esperando datos')
  const s = Math.round((p.total - p.received) / p.speed)
  if (s > MAX_ETA_S) return t('Quedan más de 2 días')
  if (s < 60) return t('Quedan {0} s', s)
  const min = Math.round(s / 60)
  if (min < 60) return t('Quedan {0} min', min)
  return t('Quedan {0} h {1} min', Math.floor(min / 60), min % 60)
}
