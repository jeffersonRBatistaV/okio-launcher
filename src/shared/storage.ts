import type { Game, GameFile } from './types.ts'

/*
 * Espacio en disco de la biblioteca. Eden solo usa la actualización más nueva de cada juego,
 * así que las anteriores (con versión conocida y más baja) se pueden mandar a la Papelera.
 */

/** Actualizaciones de un juego que ya tienen otra más nueva al lado. */
export function staleUpdates(game: Game): GameFile[] {
  const known = game.updates.filter((u) => u.version != null)
  if (known.length < 2) return []
  const newest = Math.max(...known.map((u) => u.version!))
  // Si hay dos ficheros con la misma versión más nueva, se queda uno (el primero).
  let keptNewest = false
  return known.filter((u) => {
    if (u.version === newest && !keptNewest) {
      keptNewest = true
      return false
    }
    return true
  })
}

export function gameBytes(game: Game): number {
  return [game.baseFile, ...game.updates, ...game.dlc].reduce((n, f) => n + (f?.size ?? 0), 0)
}

export interface StorageSummary {
  totalBytes: number
  /** Los juegos que más ocupan, de mayor a menor. */
  largest: { titleId: string; name: string; bytes: number }[]
  /** Juegos con actualizaciones viejas que sobran. */
  stale: { titleId: string; name: string; files: GameFile[]; bytes: number }[]
  staleBytes: number
}

export function storageSummary(games: Game[], top = 8): StorageSummary {
  const sized = games.map((g) => ({ titleId: g.titleId, name: g.name, bytes: gameBytes(g) }))
  const stale = games
    .map((g) => {
      const files = staleUpdates(g)
      return { titleId: g.titleId, name: g.name, files, bytes: files.reduce((n, f) => n + f.size, 0) }
    })
    .filter((s) => s.files.length > 0)
    .sort((a, b) => b.bytes - a.bytes)
  return {
    totalBytes: sized.reduce((n, g) => n + g.bytes, 0),
    largest: sized.filter((g) => g.bytes > 0).sort((a, b) => b.bytes - a.bytes).slice(0, top),
    stale,
    staleBytes: stale.reduce((n, s) => n + s.bytes, 0)
  }
}
