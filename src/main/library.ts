import { readdir, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import type { Game, GameFile, TitleMeta } from '../shared/types.ts'
import type { GameDir } from './eden.ts'
import { GAME_EXTENSIONS, identify, versionFromFileName } from './nsp.ts'
import { classify } from './titleid.ts'

async function listGameFiles(dir: GameDir, depth = 0): Promise<string[]> {
  let entries
  try {
    entries = await readdir(dir.path, { withFileTypes: true })
  } catch {
    return []
  }
  const out: string[] = []
  for (const e of entries) {
    const full = join(dir.path, e.name)
    if (e.isFile() && GAME_EXTENSIONS.includes(extname(e.name).toLowerCase())) out.push(full)
    else if (e.isDirectory() && dir.deepScan && depth < 8) {
      out.push(...(await listGameFiles({ path: full, deepScan: true }, depth + 1)))
    }
  }
  return out
}

export interface ScanResult {
  files: GameFile[]
  unidentified: string[]
}

export async function scanDirs(dirs: GameDir[]): Promise<ScanResult> {
  const seen = new Set<string>()
  const files: GameFile[] = []
  const unidentified: string[] = []
  for (const dir of dirs) {
    for (const path of await listGameFiles(dir)) {
      const key = path.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      const fileName = basename(path)
      const titleId = await identify(path, fileName)
      if (!titleId) {
        unidentified.push(path)
        continue
      }
      const { kind } = classify(titleId)
      const st = await stat(path)
      files.push({ path, fileName, titleId, kind, version: versionFromFileName(fileName), size: st.size, mtime: st.mtimeMs })
    }
  }
  return { files, unidentified }
}

/** Agrupa base + updates + DLC bajo el Title ID del juego base. */
export function groupGames(
  files: GameFile[],
  lookup: (baseId: string) => TitleMeta | null
): Game[] {
  const byBase = new Map<string, Game>()
  for (const f of files) {
    const { baseId } = classify(f.titleId)
    let g = byBase.get(baseId)
    if (!g) {
      g = { titleId: baseId, name: '', baseFile: null, updates: [], dlc: [], meta: null, playSeconds: 0, lastPlayed: null, addedAt: null }
      byBase.set(baseId, g)
    }
    if (f.kind === 'base') g.baseFile ??= f
    else if (f.kind === 'update') g.updates.push(f)
    else g.dlc.push(f)
  }
  for (const g of byBase.values()) {
    g.updates.sort((a, b) => (b.version ?? 0) - (a.version ?? 0))
    g.meta = lookup(g.titleId)
    g.addedAt = g.baseFile?.mtime ?? null
    g.name = g.meta?.name ?? nameFromFile(g.baseFile ?? g.updates[0] ?? g.dlc[0])
  }
  return [...byBase.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'))
}

/** Juegos descargados desde addons que no son títulos de Switch (p. ej. homebrew .nro). */
export function addonGames(
  items: { key: string; name: string; path: string; poster?: string; background?: string; description?: string; author?: string; installedAt?: string }[],
  sizeOf: (path: string) => number | null
): Game[] {
  const out: Game[] = []
  for (const it of items) {
    const size = sizeOf(it.path)
    if (size == null) continue // borrado del disco
    const fileName = basename(it.path)
    out.push({
      titleId: it.key,
      name: it.name,
      baseFile: { path: it.path, fileName, titleId: it.key, kind: 'base', version: null, size },
      updates: [],
      dlc: [],
      playSeconds: 0,
      lastPlayed: null,
      addedAt: it.installedAt ? Date.parse(it.installedAt) : null,
      meta: {
        titleId: it.key,
        nsuId: 0,
        name: it.name,
        publisher: it.author ?? null,
        description: it.description ?? null,
        intro: null,
        releaseDate: null,
        genres: ['Homebrew'],
        players: null,
        languages: [],
        ageRating: null,
        ratingContent: [],
        iconUrl: it.poster ?? null,
        bannerUrl: it.background ?? null,
        screenshots: [],
        size
      }
    })
  }
  return out
}

function nameFromFile(f: GameFile | undefined): string {
  if (!f) return '?'
  return f.fileName.replace(/\.[^.]+$/, '').replace(/\s*\[.*$/, '').trim() || f.fileName
}
