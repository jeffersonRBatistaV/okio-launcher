import { getLang, t, type Lang } from '../shared/i18n.ts'
import { createWriteStream } from 'node:fs'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { TitleDbStatus, TitleMeta } from '../shared/types.ts'
import { isBaseId, normalizeTitleId } from './titleid.ts'

/** Región e idioma de titledb: juegos de la eShop americana, con los textos en el idioma de la app. */
export function titledbFile(lang: Lang): string {
  return `US.${lang}.json`
}
const SOURCE = 'https://raw.githubusercontent.com/blawar/titledb/master/'
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

interface RawEntry {
  id?: string | null
  nsuId: number
  name?: string | null
  publisher?: string | null
  description?: string | null
  intro?: string | null
  releaseDate?: number | null
  category?: string[] | null
  numberOfPlayers?: number | null
  languages?: string[] | null
  rating?: number | null
  ratingContent?: string[] | null
  iconUrl?: string | null
  bannerUrl?: string | null
  screenshots?: string[] | null
  size?: number | null
  isDemo?: boolean
}

function toDate(n: number | null | undefined): string | null {
  if (!n) return null
  const s = String(n)
  return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null
}

function score(e: RawEntry): number {
  return (e.iconUrl ? 2 : 0) + (e.bannerUrl ? 1 : 0) + (e.description ? 1 : 0)
}

/** Convierte el JSON de titledb (por nsuId) en un índice de juegos base por Title ID. */
export function buildIndex(raw: Record<string, RawEntry>): Record<string, TitleMeta> {
  const best = new Map<string, RawEntry>()
  for (const e of Object.values(raw)) {
    const id = e.id ? normalizeTitleId(e.id) : null
    if (!id || e.isDemo || !e.name || !isBaseId(id)) continue
    // Versiones de exposición en tienda que titledb no marca como demo.
    if (/\bkiosk\b/i.test(e.name)) continue
    const prev = best.get(id)
    if (!prev || score(e) > score(prev)) best.set(id, e)
  }
  const out: Record<string, TitleMeta> = {}
  for (const [id, e] of best) {
    out[id] = {
      titleId: id,
      nsuId: e.nsuId,
      name: e.name!.trim(),
      publisher: e.publisher ?? null,
      description: e.description ?? null,
      intro: e.intro ?? null,
      releaseDate: toDate(e.releaseDate),
      genres: e.category ?? [],
      players: e.numberOfPlayers ?? null,
      languages: e.languages ?? [],
      ageRating: e.rating ?? null,
      ratingContent: e.ratingContent ?? [],
      iconUrl: e.iconUrl ?? null,
      bannerUrl: e.bannerUrl ?? null,
      screenshots: e.screenshots ?? [],
      size: e.size ?? null
    }
  }
  return out
}

export class TitleDb {
  private index: Record<string, TitleMeta> = {}
  status: TitleDbStatus = { state: 'missing', updatedAt: null, count: 0 }

  private dir: string

  constructor(dir: string) {
    this.dir = dir
  }

  /** Un índice por idioma; el español conserva el nombre de cuando era el único. */
  private indexPath(lang: Lang): string {
    return join(this.dir, lang === 'es' ? 'index.json' : `index-${lang}.json`)
  }

  get(titleId: string): TitleMeta | null {
    return this.index[titleId] ?? null
  }

  private allCache: TitleMeta[] | null = null

  all(): TitleMeta[] {
    this.allCache ??= Object.values(this.index).filter((m) => !/\bkiosk\b/i.test(m.name))
    return this.allCache
  }

  /** Carga el índice local del idioma de la app. Si aún no está, usa el del otro mientras se descarga. */
  async load(): Promise<void> {
    const lang = getLang()
    this.allCache = null
    try {
      const path = this.indexPath(lang)
      const [text, st] = await Promise.all([readFile(path, 'utf8'), stat(path)])
      this.index = JSON.parse(text)
      this.status = {
        state: 'ok',
        updatedAt: st.mtime.toISOString(),
        count: Object.keys(this.index).length
      }
    } catch {
      this.index = await readFile(this.indexPath(lang === 'es' ? 'en' : 'es'), 'utf8').then(JSON.parse).catch(() => ({}))
      this.status = { state: 'missing', updatedAt: null, count: Object.keys(this.index).length }
    }
  }

  isStale(): boolean {
    if (!this.status.updatedAt) return true
    return Date.now() - Date.parse(this.status.updatedAt) > MAX_AGE_MS
  }

  /** Descarga titledb, construye el índice y borra el fichero original. */
  async update(onProgress: (msg: string) => void): Promise<void> {
    const prev = this.status
    const lang = getLang()
    const file = titledbFile(lang)
    this.status = { ...prev, state: 'downloading' }
    const rawPath = join(this.dir, file)
    try {
      await mkdir(this.dir, { recursive: true })
      onProgress(t('Descargando titledb…'))
      const res = await fetch(SOURCE + file)
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
      const total = Number(res.headers.get('content-length') ?? 0)
      let done = 0
      let lastPct = -1
      const body = Readable.fromWeb(res.body as never)
      body.on('data', (chunk: Buffer) => {
        done += chunk.length
        const pct = total ? Math.floor((done / total) * 100) : -1
        if (pct !== lastPct && pct % 5 === 0) {
          lastPct = pct
          onProgress(t('Descargando titledb… {0}%', pct))
        }
      })
      await pipeline(body, createWriteStream(rawPath))
      onProgress(t('Procesando catálogo…'))
      const raw = JSON.parse(await readFile(rawPath, 'utf8')) as Record<string, RawEntry>
      const index = buildIndex(raw)
      await writeFile(this.indexPath(lang), JSON.stringify(index))
      await rm(rawPath, { force: true })
      await this.load()
      onProgress(t('Catálogo listo: {0} juegos', this.status.count))
    } catch (err) {
      await rm(rawPath, { force: true })
      this.status = { ...prev, state: 'error', error: String(err) }
      onProgress(t('Error al actualizar titledb: {0}', err))
    }
  }
}
