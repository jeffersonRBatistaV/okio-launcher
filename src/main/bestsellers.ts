import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { TitleMeta } from '../shared/types.ts'
import { fold } from './catalog.ts'

/*
 * Juegos más vendidos de Switch, según la lista de Wikipedia
 * "List of best-selling Nintendo Switch video games" (ventas totales; licencia CC BY-SA).
 * Nintendo no publica un ranking consultable sin cuenta, así que esta es la fuente.
 * La lista está en inglés y titledb en español: se empareja por fecha de lanzamiento
 * y palabras en común ("Pokémon Scarlet" ↔ "Pokémon Escarlata").
 */

const PAGE = 'List_of_best-selling_Nintendo_Switch_video_games'
const BESTSELLERS_API = `https://en.wikipedia.org/w/api.php?action=parse&page=${PAGE}&prop=wikitext&format=json&formatversion=2`
const URL = BESTSELLERS_API
export const BESTSELLERS_SOURCE = `https://en.wikipedia.org/wiki/${PAGE}`
const MAX_AGE_MS = 7 * 24 * 3600 * 1000

export interface BestSeller {
  title: string
  /** Millones de copias. */
  millions: number
  /** AAAA-MM-DD */
  released: string | null
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

/** {{dts|April 28, 2017}} o {{dts|2017|04|28}} → 2017-04-28 */
export function parseDts(s: string): string | null {
  const m = /\{\{\s*dts\s*\|([^}]*)\}\}/i.exec(s)
  if (!m) return null
  const parts = m[1].split('|').map((p) => p.trim()).filter((p) => !p.includes('='))
  if (parts.length >= 3 && /^\d{4}$/.test(parts[0])) {
    const month = /^\d+$/.test(parts[1]) ? Number(parts[1]) : MONTHS.indexOf(parts[1].toLowerCase()) + 1
    return month > 0 ? `${parts[0]}-${pad(month)}-${pad(Number(parts[2]))}` : null
  }
  const d = /([a-z]+)\s+(\d{1,2}),\s*(\d{4})/i.exec(parts[0] ?? '') ?? null
  if (d) {
    const month = MONTHS.indexOf(d[1].toLowerCase()) + 1
    if (month > 0) return `${d[3]}-${pad(month)}-${pad(Number(d[2]))}`
  }
  const e = /(\d{1,2})\s+([a-z]+)\s+(\d{4})/i.exec(parts[0] ?? '')
  if (e) {
    const month = MONTHS.indexOf(e[2].toLowerCase()) + 1
    if (month > 0) return `${e[3]}-${pad(month)}-${pad(Number(e[1]))}`
  }
  return null
}

/** Texto visible de una celda de wikitexto: sin enlaces, cursivas, referencias ni plantillas. */
export function wikiText(s: string): string {
  return s
    .replace(/<ref[^>]*\/>/g, '')
    .replace(/<ref[\s\S]*?<\/ref>/g, '')
    .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2')
    .replace(/\[\[([^\]]*)\]\]/g, '$1')
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/'{2,}/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Lee la tabla principal de la página, en el orden de la lista (más vendido primero). */
export function parseBestsellers(wikitext: string): BestSeller[] {
  const out: BestSeller[] = []
  const rows = wikitext.split(/\n\|-/)
  let lastAsOf: string | null = null
  for (const row of rows) {
    const head = /^!\s*scope="row"\s*\|\s*(.+)$/m.exec(row)
    if (!head) continue
    const title = wikiText(head[1])
    const sold = /\{\{\s*nts\s*\|\s*([\d.]+)\s*\}\}\s*(?:\{\{nbsp\}\}|\s|&nbsp;)*million/i.exec(row)
    if (!title || !sold) continue
    // Fechas de la fila: la primera puede ser "a fecha de" (as of), compartida con rowspan.
    const dates = [...row.matchAll(/\{\{\s*dts\s*\|[^}]*\}\}/gi)].map((m) => parseDts(m[0]))
    let released: string | null = null
    if (dates.length >= 2) {
      lastAsOf = dates[0]
      released = dates[1]
    } else if (dates.length === 1) {
      // Si solo hay una, es el lanzamiento salvo que coincida con el "as of" vigente.
      released = dates[0] !== lastAsOf ? dates[0] : null
    }
    out.push({ title, millions: Number(sold[1]), released })
  }
  return out
}

const GENERIC = new Set([
  'the', 'and', 'of', 'for', 'edition', 'deluxe', 'game', 'games', 'nintendo', 'switch', 'super', 'new', 'de', 'del', 'la', 'el', 'los', 'las', 'y', 'en'
])

function tokens(s: string): Set<string> {
  return new Set(
    fold(s)
      .split(/[^a-z0-9]+/)
      .filter((t) => (t.length >= 3 || /^\d+$/.test(t)) && !GENERIC.has(t))
  )
}

function daysBetween(a: string, b: string): number {
  return Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000
}

/**
 * Empareja la lista con el catálogo. Devuelve titleId → millones vendidos.
 * Si una entrada agrupa dos juegos (Pokémon Escarlata y Púrpura), se quedan los dos.
 */
export function matchBestsellers(list: BestSeller[], all: TitleMeta[]): Map<string, number> {
  const result = new Map<string, number>()
  const byName = new Map<string, TitleMeta[]>()
  for (const m of all) {
    const k = fold(m.name).replace(/[^a-z0-9]+/g, ' ').trim()
    byName.set(k, [...(byName.get(k) ?? []), m])
  }
  for (const b of list) {
    const want = tokens(b.title)
    let best: TitleMeta[] = []
    let bestScore = 0
    if (b.released) {
      for (const m of all) {
        if (!m.releaseDate || daysBetween(m.releaseDate, b.released) > 10) continue
        const own = tokens(m.name)
        let score = 0
        for (const t of own) if (want.has(t)) score++
        // Al menos la mitad de las palabras del juego tienen que estar en el título de la lista:
        // "Instant Sports Plus" no es "Nintendo Switch Sports" aunque salieran la misma semana.
        if (score === 0 || score / own.size < 0.5) continue
        if (score > bestScore) {
          bestScore = score
          best = [m]
        } else if (score === bestScore) best.push(m)
      }
    }
    if (!best.length) best = byName.get(fold(b.title).replace(/[^a-z0-9]+/g, ' ').trim()) ?? []
    for (const m of best) if (!result.has(m.titleId)) result.set(m.titleId, b.millions)
  }
  return result
}

/** Descarga y cachea la lista (7 días). Si falla, sigue con la copia guardada o sin nada. */
export class BestSellers {
  private file: string
  private list: BestSeller[] = []
  private fetchedAt = 0

  constructor(dir: string) {
    this.file = join(dir, 'bestsellers.json')
  }

  async load(): Promise<void> {
    try {
      const data = JSON.parse(await readFile(this.file, 'utf8'))
      if (Array.isArray(data.list)) this.list = data.list
      this.fetchedAt = Number(data.fetchedAt) || 0
    } catch {
      // primera vez
    }
  }

  get(): BestSeller[] {
    return this.list
  }

  async refresh(force = false): Promise<BestSeller[]> {
    if (!force && this.list.length && Date.now() - this.fetchedAt < MAX_AGE_MS) return this.list
    try {
      const res = await fetch(URL, {
        headers: { 'User-Agent': 'Okio/0.1 (lanzador personal de juegos)' },
        signal: AbortSignal.timeout(20_000)
      })
      if (!res.ok) return this.list
      const json = (await res.json()) as { parse?: { wikitext?: string } }
      const list = parseBestsellers(json.parse?.wikitext ?? '')
      if (list.length >= 20) {
        this.list = list
        this.fetchedAt = Date.now()
        await mkdir(join(this.file, '..'), { recursive: true })
        await writeFile(this.file, JSON.stringify({ fetchedAt: this.fetchedAt, list }))
      }
    } catch {
      // sin red: se queda lo que hubiera
    }
    return this.list
  }
}
