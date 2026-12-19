import type { CalendarMonth, CatalogItem, CatalogPage, CatalogQuery, TitleMeta } from '../shared/types.ts'
import { searchMatcher } from '../shared/search.ts'

/** Quita acentos y ™/® para buscar sin depender de cómo se escriba. */
export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ™®©]/g, '')
    .toLowerCase()
}

/** Contenido sexual explícito según los descriptores ESRB de la eShop (el catálogo puede estar en español o en inglés). */
const ADULT = ['desnudez', 'contenido sexual', 'temas sexuales', 'nudity', 'sexual content', 'sexual themes']
export function isAdult(m: TitleMeta): boolean {
  return m.ratingContent.some((c) => ADULT.some((a) => fold(c).includes(a))) || /\bhentai\b/i.test(m.name)
}

export function today(): string {
  return new Date().toISOString().slice(0, 10)
}

export function toItem(
  m: TitleMeta,
  owned: Set<string>,
  wished: Set<string>,
  sold?: Map<string, number>,
  scores?: Map<string, number>
): CatalogItem {
  return {
    sold: sold?.get(m.titleId) ?? null,
    metascore: scores?.get(m.titleId) ?? null,
    titleId: m.titleId,
    name: m.name,
    iconUrl: m.iconUrl,
    publisher: m.publisher,
    releaseDate: m.releaseDate,
    owned: owned.has(m.titleId),
    wished: wished.has(m.titleId)
  }
}

/** sold: titleId → millones vendidos; hace falta para el orden 'bestsellers'. */
export function filterCatalog(
  all: TitleMeta[],
  q: CatalogQuery,
  owned: Set<string>,
  wished: Set<string>,
  sold: Map<string, number> = new Map()
): TitleMeta[] {
  const matches = q.search?.trim() ? searchMatcher(q.search) : null
  const now = today()
  const sort = q.sort ?? 'recent'
  const publisher = q.publisher ? fold(q.publisher) : null
  let list = all.filter((m) => {
    if (q.wishlistOnly && !wished.has(m.titleId)) return false
    if (q.hideOwned && owned.has(m.titleId)) return false
    if (q.genre && !m.genres.includes(q.genre)) return false
    if (q.minPlayers && (m.players ?? 0) < q.minPlayers) return false
    if (q.year && !m.releaseDate?.startsWith(String(q.year))) return false
    if (publisher && fold(m.publisher ?? '') !== publisher) return false
    if (sort === 'upcoming' && !(m.releaseDate && m.releaseDate > now)) return false
    if (sort === 'bestsellers' && !sold.has(m.titleId)) return false
    if (matches && !matches(`${m.name} ${m.publisher ?? ''}`)) return false
    return true
  })
  const byName = (a: TitleMeta, b: TitleMeta) => a.name.localeCompare(b.name, 'es')
  if (sort === 'recent') {
    // Primero lo ya publicado, del más nuevo al más viejo; lo que no tiene fecha, al final.
    list = list.sort((a, b) => {
      const da = a.releaseDate && a.releaseDate <= now ? a.releaseDate : ''
      const db = b.releaseDate && b.releaseDate <= now ? b.releaseDate : ''
      return db.localeCompare(da) || byName(a, b)
    })
  } else if (sort === 'upcoming') {
    list = list.sort((a, b) => a.releaseDate!.localeCompare(b.releaseDate!) || byName(a, b))
  } else if (sort === 'bestsellers') {
    list = list.sort((a, b) => sold.get(b.titleId)! - sold.get(a.titleId)! || byName(a, b))
  } else if (sort === 'size') {
    list = list.sort((a, b) => (b.size ?? 0) - (a.size ?? 0) || byName(a, b))
  } else {
    list = list.sort(byName)
  }
  return list
}

/** Lista de deseos en el orden en que se añadieron; ignora ids desconocidos y repetidos. */
export function wishlistItems(
  ids: string[],
  all: TitleMeta[],
  owned: Set<string>,
  sold?: Map<string, number>,
  scores?: Map<string, number>
): CatalogItem[] {
  const byId = new Map(all.map((m) => [m.titleId, m]))
  const wished = new Set(ids)
  const seen = new Set<string>()
  const items: CatalogItem[] = []
  for (const id of ids) {
    if (seen.has(id)) continue
    seen.add(id)
    const m = byId.get(id)
    if (m) items.push(toItem(m, owned, wished, sold, scores))
  }
  return items
}

export function queryCatalog(
  all: TitleMeta[],
  q: CatalogQuery,
  owned: Set<string>,
  wished: Set<string>,
  sold: Map<string, number> = new Map(),
  scores: Map<string, number> = new Map()
): CatalogPage {
  const list = filterCatalog(all, q, owned, wished, sold)
  const offset = Math.max(0, q.offset ?? 0)
  const limit = Math.min(500, Math.max(1, q.limit ?? 120))
  return {
    items: list.slice(offset, offset + limit).map((m) => toItem(m, owned, wished, sold, scores)),
    total: list.length
  }
}

/** Géneros ordenados por número de juegos. */
export function genresOf(all: TitleMeta[]): string[] {
  const count = new Map<string, number>()
  for (const m of all) for (const g of m.genres) count.set(g, (count.get(g) ?? 0) + 1)
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g)
}

/** Años con lanzamientos, del más reciente al más antiguo. */
export function yearsOf(all: TitleMeta[]): number[] {
  const years = new Set<number>()
  for (const m of all) if (m.releaseDate) years.add(Number(m.releaseDate.slice(0, 4)))
  return [...years].filter((y) => y >= 2017).sort((a, b) => b - a)
}

/**
 * Juegos parecidos: comparten géneros (ponderado por lo raro que es cada género),
 * con un plus por la misma editora y por ser recientes.
 */
export function similarTo(all: TitleMeta[], target: TitleMeta, limit = 20, exclude = new Set<string>()): TitleMeta[] {
  if (!target.genres.length) return []
  const genreCount = new Map<string, number>()
  for (const m of all) for (const g of m.genres) genreCount.set(g, (genreCount.get(g) ?? 0) + 1)
  const weight = (g: string) => 1 / Math.log(2 + (genreCount.get(g) ?? 1))
  const targetGenres = new Set(target.genres)
  const now = today()
  const scored: { m: TitleMeta; score: number }[] = []
  for (const m of all) {
    if (m.titleId === target.titleId || exclude.has(m.titleId) || !m.iconUrl) continue
    let score = 0
    for (const g of m.genres) if (targetGenres.has(g)) score += weight(g)
    if (score === 0) continue
    // Penaliza géneros que el objetivo no tiene, para no mezclar cosas muy distintas.
    for (const g of m.genres) if (!targetGenres.has(g)) score -= weight(g) * 0.5
    if (target.publisher && m.publisher === target.publisher) score += 0.3
    if (m.releaseDate && m.releaseDate <= now && m.releaseDate >= '2022') score += 0.1
    if (score > 0) scored.push({ m, score })
  }
  return scored
    .sort((a, b) => b.score - a.score || (b.m.releaseDate ?? '').localeCompare(a.m.releaseDate ?? ''))
    .slice(0, limit)
    .map((x) => x.m)
}

/** Lanzamientos de un mes ("2026-12"), agrupados por día. */
export function calendarMonth(
  all: TitleMeta[],
  month: string,
  owned: Set<string>,
  wished: Set<string>,
  wishlistOnly = false,
  scores: Map<string, number> = new Map()
): CalendarMonth {
  const days = new Map<string, CatalogItem[]>()
  let first = '9999-99'
  let last = '0000-00'
  for (const m of all) {
    if (!m.releaseDate) continue
    const mm = m.releaseDate.slice(0, 7)
    if (mm >= '2017-03') {
      if (mm < first) first = mm
      if (mm > last) last = mm
    }
    if (mm !== month || (wishlistOnly && !wished.has(m.titleId))) continue
    if (!days.has(m.releaseDate)) days.set(m.releaseDate, [])
    days.get(m.releaseDate)!.push(toItem(m, owned, wished, undefined, scores))
  }
  for (const list of days.values()) {
    // Primero lo que te interesa: tu lista y tu biblioteca; luego lo que tiene imagen.
    list.sort((a, b) => Number(b.wished) - Number(a.wished) || Number(b.owned) - Number(a.owned) || Number(!!b.iconUrl) - Number(!!a.iconUrl) || a.name.localeCompare(b.name, 'es'))
  }
  return {
    month,
    days: [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, items]) => ({ date, items })),
    first,
    last
  }
}
