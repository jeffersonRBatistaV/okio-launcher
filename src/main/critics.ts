import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { CriticRating, CriticReview, TitleMeta } from '../shared/types.ts'
import { fold } from './catalog.ts'

/**
 * Puntuaciones y reseñas de la crítica (Metacritic) para el catálogo de Switch.
 * Se consultan al abrir cada juego o tarjeta y se guardan en caché en disco,
 * así que funciona sin addons ni claves de API.
 */

const SEARCH_URL = 'https://backend.metacritic.com/finder/metacritic/search'
const GAME_URL = 'https://backend.metacritic.com/games/metacritic'
const REVIEWS_URL = 'https://backend.metacritic.com/reviews/metacritic/critic/games'
const USER_AGENT = 'Okio/0.1 (lanzador personal de juegos)'
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000
const MISS_AGE_MS = 7 * 24 * 60 * 60 * 1000
const MAX_PARALLEL = 2

export interface CriticCandidate {
  title: string
  score: number | null
  platforms: string[]
  releaseDate: string | null
  url: string | null
  slug: string | null
}

export interface CriticQuery {
  name: string
  releaseDate?: string | null
}

const STOP = new Set([
  'the', 'and', 'of', 'for', 'a', 'an', 'to', 'in', 'on',
  'de', 'del', 'la', 'el', 'los', 'las', 'y', 'en', 'con',
  'nintendo', 'switch', 'edition', 'edicion', 'deluxe', 'game', 'juego'
])

const SENTIMENTS: Record<string, string> = {
  'universal acclaim': 'Aclamación universal',
  'generally favorable': 'Críticas generalmente favorables',
  'mixed or average': 'Críticas mixtas',
  'generally unfavorable': 'Críticas generalmente desfavorables',
  'overwhelming dislike': 'Rechazo generalizado'
}

export function verdictForScore(score: number): string {
  if (score >= 81) return 'Aclamación universal'
  if (score >= 61) return 'Críticas generalmente favorables'
  if (score >= 40) return 'Críticas mixtas'
  if (score >= 20) return 'Críticas generalmente desfavorables'
  return 'Rechazo generalizado'
}

export function translateSentiment(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) return null
  return SENTIMENTS[raw.trim().toLowerCase()] ?? raw.trim()
}

/** Texto que se envía a la búsqueda de Metacritic. */
export function criticQuery(name: string): string {
  return name.replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim().slice(0, 160)
}

function tokens(s: string): Set<string> {
  return new Set(
    fold(s)
      .replace(/[^a-z0-9]+/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !STOP.has(t))
  )
}

function isSwitchPlatform(p: string): boolean {
  return /nintendo\s*switch/i.test(p)
}

function daysBetween(a: string | null | undefined, b: string | null | undefined): number | null {
  if (!a || !b) return null
  const ta = Date.parse(a)
  const tb = Date.parse(b)
  if (Number.isNaN(ta) || Number.isNaN(tb)) return null
  return Math.abs(ta - tb) / 86_400_000
}

function slugFromUrl(url: string | null): string | null {
  if (!url) return null
  const m = /\/game\/([^/?#]+)/i.exec(url)
  return m ? m[1] : null
}

/** Convierte la respuesta JSON de búsqueda de Metacritic en candidatos. */
export function parseCriticSearch(data: unknown): CriticCandidate[] {
  const items = (data as { data?: { items?: unknown } } | null)?.data?.items
  if (!Array.isArray(items)) return []
  const out: CriticCandidate[] = []
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue
    const it = raw as Record<string, any>
    if (it.type !== 'game-title') continue
    if (typeof it.title !== 'string' || !it.title.trim()) continue
    const rawScore = it.criticScoreSummary?.score
    // Metacritic devuelve 0 en la búsqueda cuando aún no tiene nota (no es un 0 real).
    const score = typeof rawScore === 'number' && Number.isFinite(rawScore) && rawScore > 0 && rawScore <= 100 ? rawScore : null
    const platforms = Array.isArray(it.platforms)
      ? it.platforms.map((p: any) => String(p?.name ?? '')).filter(Boolean)
      : []
    const releaseDate =
      typeof it.releaseDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(it.releaseDate)
        ? it.releaseDate.slice(0, 10)
        : null
    const rawUrl = typeof it.criticScoreSummary?.url === 'string' ? it.criticScoreSummary.url : null
    const url = rawUrl ? (/^https?:/i.test(rawUrl) ? rawUrl : `https://www.metacritic.com${rawUrl}`) : null
    const slug = typeof it.slug === 'string' && it.slug.trim() ? it.slug.trim() : slugFromUrl(rawUrl)
    out.push({ title: it.title.trim(), score, platforms, releaseDate, url, slug })
  }
  return out
}

/**
 * Elige la ficha de Metacritic que corresponde al juego de Switch.
 * Prioriza el nombre y la fecha de lanzamiento (titledb está en español y
 * Metacritic en inglés: "Pokémon Escarlata" ↔ "Pokemon Scarlet").
 */
export function matchCriticCandidate(meta: CriticQuery, candidates: CriticCandidate[]): CriticCandidate | null {
  const want = tokens(meta.name)
  if (!want.size) return null
  let best: CriticCandidate | null = null
  let bestScore = 0
  for (const c of candidates) {
    if (c.score == null || !c.platforms.some(isSwitchPlatform)) continue
    const have = tokens(c.title)
    if (!have.size) continue
    let common = 0
    for (const t of want) if (have.has(t)) common++
    if (common === 0) continue
    const cover = common / want.size
    const precision = common / have.size
    const nameScore = 0.72 * cover + 0.28 * precision
    const dist = daysBetween(meta.releaseDate, c.releaseDate)
    let bonus = 0
    if (dist != null) {
      if (dist <= 3) bonus = 0.55
      else if (dist <= 45) bonus = 0.3
      else if (dist <= 400) bonus = 0.1
      else if (dist > 800) bonus = -0.2
    }
    const titlePenalty = Math.max(0, have.size - want.size) * 0.04
    const total = nameScore + bonus - titlePenalty
    if (nameScore < 0.32 && !(dist != null && dist <= 3 && nameScore >= 0.22)) continue
    if (total > bestScore) {
      bestScore = total
      best = c
    }
  }
  return best
}

function asCount(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null
}

export interface CriticSummary {
  reviewCount: number | null
  positive: number | null
  mixed: number | null
  negative: number | null
  verdict: string | null
}

/** Datos de /games/metacritic/{slug}/web: recuento, reparto y veredicto. */
export function parseCriticSummary(data: unknown): CriticSummary {
  const root = (data as { data?: { item?: Record<string, any> } } | null)?.data?.item
  const s = root?.criticScoreSummary ?? root ?? null
  const rawSentiment = typeof s?.sentiment === 'string' ? s.sentiment : null
  return {
    reviewCount: asCount(s?.reviewCount),
    positive: asCount(s?.positiveCount),
    mixed: asCount(s?.neutralCount),
    negative: asCount(s?.negativeCount),
    verdict: translateSentiment(rawSentiment)
  }
}

/** Reseñas destacadas de /reviews/metacritic/critic/games/{slug}/summary/web. */
export function parseCriticReviews(data: unknown, limit = 4): CriticReview[] {
  const item = (data as { data?: { item?: Record<string, any> } } | null)?.data?.item
  const pools = [item?.default, item?.positive, item?.neutral, item?.negative]
  const out: CriticReview[] = []
  const seen = new Set<string>()
  for (const pool of pools) {
    if (!Array.isArray(pool)) continue
    for (const raw of pool) {
      if (out.length >= limit) return out
      if (!raw || typeof raw !== 'object') continue
      const r = raw as Record<string, any>
      const quote = typeof r.quote === 'string' ? r.quote.trim() : ''
      const publication = typeof r.publicationName === 'string' ? r.publicationName.trim() : ''
      const score = typeof r.score === 'number' && Number.isFinite(r.score) && r.score >= 0 && r.score <= 100 ? Math.round(r.score) : null
      if (quote.length < 20 || !publication || score == null) continue
      const key = `${publication}|${quote.slice(0, 40)}`
      if (seen.has(key)) continue
      seen.add(key)
      const url = typeof r.url === 'string' && /^https:\/\//i.test(r.url) ? r.url : null
      const author = typeof r.author === 'string' && r.author.trim() ? r.author.trim() : null
      const date = typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(r.date) ? r.date.slice(0, 10) : null
      out.push({ quote, score, publication, author, date, url })
    }
  }
  return out
}

interface CacheEntry {
  rating: CriticRating | null
  at: number
  /** Ya se pidieron el reparto y las reseñas destacadas. */
  detailed?: boolean
}

function isReview(v: unknown): v is CriticReview {
  if (!v || typeof v !== 'object') return false
  const r = v as Record<string, unknown>
  return (
    typeof r.quote === 'string' &&
    typeof r.score === 'number' &&
    typeof r.publication === 'string' &&
    (r.author === null || typeof r.author === 'string') &&
    (r.date === null || typeof r.date === 'string') &&
    (r.url === null || typeof r.url === 'string')
  )
}

function isRating(v: unknown): v is CriticRating {
  if (!v || typeof v !== 'object') return false
  const r = v as Record<string, unknown>
  const nullableNumber = (x: unknown) => x === null || typeof x === 'number'
  return (
    r.source === 'metacritic' &&
    typeof r.score === 'number' &&
    Number.isFinite(r.score) &&
    r.score > 0 &&
    r.score <= 100 &&
    (r.url === null || typeof r.url === 'string') &&
    (r.slug === undefined || r.slug === null || typeof r.slug === 'string') &&
    nullableNumber(r.reviewCount) &&
    nullableNumber(r.positive) &&
    nullableNumber(r.mixed) &&
    nullableNumber(r.negative) &&
    (r.verdict === null || typeof r.verdict === 'string') &&
    Array.isArray(r.reviews) &&
    r.reviews.every(isReview)
  )
}

function httpGetJson(url: string, timeoutMs = 15_000): Promise<unknown> {
  return fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs)
  }).then(async (res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res.json()
  })
}

export class Critics {
  private map = new Map<string, CacheEntry>()
  private inflight = new Map<string, Promise<CriticRating | null>>()
  private file: string
  private active = 0
  private waiting: (() => void)[] = []
  private saveTimer: ReturnType<typeof setTimeout> | null = null

  constructor(dir: string) {
    this.file = join(dir, 'ratings.json')
  }

  async load(): Promise<void> {
    try {
      const data = JSON.parse(await readFile(this.file, 'utf8')) as Record<string, unknown>
      if (!data || typeof data !== 'object') return
      for (const [id, raw] of Object.entries(data)) {
        if (!raw || typeof raw !== 'object') continue
        const e = raw as Partial<CacheEntry>
        const at = Number(e.at) || 0
        // Formato antiguo (solo nota): se descarta para volver a pedirlo con el detalle.
        if (e.rating == null) {
          this.map.set(id, { rating: null, at })
        } else if (isRating(e.rating)) {
          this.map.set(id, { rating: e.rating, at, detailed: !!e.detailed })
        }
      }
    } catch {
      // primera vez o caché corrupta
    }
  }

  cached(titleId: string): CriticRating | null {
    return this.map.get(titleId)?.rating ?? null
  }

  /** titleId → nota para ponerla en las tarjetas sin otra petición. */
  scores(): Map<string, number> {
    const out = new Map<string, number>()
    for (const [id, e] of this.map) if (e.rating) out.set(id, e.rating.score)
    return out
  }

  async rating(meta: TitleMeta, detailed = false): Promise<CriticRating | null> {
    const id = meta.titleId
    for (let attempt = 0; attempt < 3; attempt++) {
      const hit = this.map.get(id)
      if (hit) {
        const age = Date.now() - hit.at
        const fresh = hit.rating ? age < MAX_AGE_MS : age < MISS_AGE_MS
        if (fresh && (!detailed || !hit.rating || hit.detailed)) return hit.rating
      }
      const pending = this.inflight.get(id)
      if (pending) {
        await pending
        continue
      }
      const task = this.slot(() => this.resolve(meta, id, detailed))
        .then((res) => {
          this.map.set(id, res.entry)
          this.saveSoon()
          this.inflight.delete(id)
          return res.rating
        })
        .catch(() => {
          this.inflight.delete(id)
          return null
        })
      this.inflight.set(id, task)
      return task
    }
    return this.cached(id)
  }

  private async resolve(meta: TitleMeta, id: string, detailed: boolean): Promise<{ entry: CacheEntry; rating: CriticRating | null }> {
    const existing = this.map.get(id)
    const now = Date.now()
    let rating: CriticRating | null = null
    let detailedDone = false
    if (existing) {
      const age = now - existing.at
      if (existing.rating && age < MAX_AGE_MS) {
        rating = existing.rating
        detailedDone = !!existing.detailed
      } else if (!existing.rating && age < MISS_AGE_MS) {
        return { entry: existing, rating: null }
      }
    }
    if (!rating) {
      rating = await this.fetchBasic(meta)
      detailedDone = false
    }
    if (rating && detailed && !detailedDone) {
      const res = await this.fetchDetails(rating).catch(() => ({ rating, ok: false }))
      rating = res.rating
      if (res.ok) detailedDone = true
    }
    return { entry: { rating, at: Date.now(), detailed: detailedDone }, rating }
  }

  private async slot<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= MAX_PARALLEL) await new Promise<void>((resolve) => this.waiting.push(resolve))
    this.active++
    try {
      const result = await task()
      // Pequeña pausa para no encadenar búsquedas contra el servidor.
      await new Promise((resolve) => setTimeout(resolve, 200))
      return result
    } finally {
      this.active--
      this.waiting.shift()?.()
    }
  }

  private async fetchBasic(meta: CriticQuery): Promise<CriticRating | null> {
    const query = criticQuery(meta.name)
    if (!query) return null
    const url = `${SEARCH_URL}/${encodeURIComponent(query)}/web?limit=50`
    const candidates = parseCriticSearch(await httpGetJson(url))
    const hit = matchCriticCandidate(meta, candidates)
    if (!hit || hit.score == null) return null
    return {
      source: 'metacritic',
      score: hit.score,
      url: hit.url,
      slug: hit.slug,
      reviewCount: null,
      positive: null,
      mixed: null,
      negative: null,
      verdict: null,
      reviews: []
    }
  }

  private async fetchDetails(rating: CriticRating): Promise<{ rating: CriticRating; ok: boolean }> {
    if (!rating.slug) return { rating, ok: false }
    const slug = encodeURIComponent(rating.slug)
    const [product, reviews] = await Promise.all([
      httpGetJson(`${GAME_URL}/${slug}/web`),
      httpGetJson(`${REVIEWS_URL}/${slug}/summary/web`).catch(() => null)
    ])
    const summary = parseCriticSummary(product)
    const list = reviews ? parseCriticReviews(reviews) : []
    return {
      rating: {
        ...rating,
        reviewCount: summary.reviewCount,
        positive: summary.positive,
        mixed: summary.mixed,
        negative: summary.negative,
        verdict: summary.verdict ?? verdictForScore(rating.score),
        reviews: list
      },
      ok: true
    }
  }

  private saveSoon(): void {
    if (this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      void this.save()
    }, 600)
  }

  private async save(): Promise<void> {
    try {
      await mkdir(join(this.file, '..'), { recursive: true })
      await writeFile(this.file, JSON.stringify(Object.fromEntries(this.map)))
    } catch {
      // si falla la caché en disco, se sigue funcionando en memoria
    }
  }
}
