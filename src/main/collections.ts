import { t } from '../shared/i18n.ts'
import type { Collection } from '../shared/types.ts'

/*
 * Colecciones propias del usuario. "Favoritos" siempre existe (id "fav") y no se puede
 * renombrar ni borrar. Las funciones devuelven listas nuevas: no cambian la que reciben.
 */

export const FAVORITES = 'fav'
export const MAX_NAME = 40

export function normalizeCollections(list: unknown): Collection[] {
  const out: Collection[] = []
  if (Array.isArray(list))
    for (const c of list) {
      if (!c || typeof c !== 'object') continue
      const { id, name, titleIds } = c as Record<string, unknown>
      if (typeof id !== 'string' || typeof name !== 'string' || out.some((o) => o.id === id)) continue
      out.push({ id, name: name.slice(0, MAX_NAME), titleIds: Array.isArray(titleIds) ? [...new Set(titleIds.filter((t): t is string => typeof t === 'string'))] : [] })
    }
  const fav = out.find((c) => c.id === FAVORITES)
  if (fav) fav.name = t('Favoritos')
  else out.unshift({ id: FAVORITES, name: t('Favoritos'), titleIds: [] })
  return [out.find((c) => c.id === FAVORITES)!, ...out.filter((c) => c.id !== FAVORITES)]
}

function cleanName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME)
}

export function toggleIn(list: Collection[], collectionId: string, titleId: string): Collection[] {
  return list.map((c) =>
    c.id !== collectionId ? c : { ...c, titleIds: c.titleIds.includes(titleId) ? c.titleIds.filter((t) => t !== titleId) : [titleId, ...c.titleIds] }
  )
}

/** Crea una colección (con un juego dentro, si se indica). Un nombre vacío o repetido no crea nada. */
export function createCollection(list: Collection[], name: string, titleId: string | null, id: string): Collection[] {
  const n = cleanName(name)
  if (!n || list.some((c) => c.name.toLowerCase() === n.toLowerCase())) return list
  return [...list, { id, name: n, titleIds: titleId ? [titleId] : [] }]
}

export function renameCollection(list: Collection[], collectionId: string, name: string): Collection[] {
  const n = cleanName(name)
  if (!n || collectionId === FAVORITES || list.some((c) => c.id !== collectionId && c.name.toLowerCase() === n.toLowerCase())) return list
  return list.map((c) => (c.id === collectionId ? { ...c, name: n } : c))
}

export function deleteCollection(list: Collection[], collectionId: string): Collection[] {
  return collectionId === FAVORITES ? list : list.filter((c) => c.id !== collectionId)
}
