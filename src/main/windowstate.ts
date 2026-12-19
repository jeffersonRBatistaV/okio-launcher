/* Sin Electron: se prueba con node --test. */

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface WindowState extends Rect {
  maximized: boolean
}

/**
 * Posición guardada de la ventana, si sigue siendo usable: tamaño mínimo y al menos una buena
 * parte de la barra superior dentro de alguna pantalla (si se desconectó un monitor, no vale).
 */
export function restoreBounds(saved: unknown, workAreas: Rect[], min = { width: 900, height: 600 }): WindowState | null {
  if (!saved || typeof saved !== 'object') return null
  const s = saved as Partial<WindowState>
  const nums = [s.x, s.y, s.width, s.height]
  if (!nums.every((n) => typeof n === 'number' && Number.isFinite(n))) return null
  const r = { x: s.x!, y: s.y!, width: Math.max(s.width!, min.width), height: Math.max(s.height!, min.height) }
  // La franja superior (donde se agarra la ventana) tiene que verse al menos 200 px en una pantalla.
  const visible = workAreas.some((a) => {
    const w = Math.min(r.x + r.width, a.x + a.width) - Math.max(r.x, a.x)
    const topInside = r.y >= a.y - 8 && r.y < a.y + a.height - 40
    return w >= 200 && topInside
  })
  return visible ? { ...r, maximized: s.maximized === true } : null
}
