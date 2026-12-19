import { existsSync } from 'node:fs'
import { readFile, readdir, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export interface GameDir {
  path: string
  deepScan: boolean
}

/** Entradas especiales de Eden que no son carpetas del disco. */
const VIRTUAL_DIRS = new Set(['SDMC', 'USERNAND', 'SYSNAND'])

/** Extrae las carpetas de juegos de qt-config.ini (Paths\gamedirs\N\...). */
export function parseGameDirs(ini: string): GameDir[] {
  const paths = new Map<string, string>()
  const deep = new Map<string, boolean>()
  for (const raw of ini.split(/\r?\n/)) {
    const m = raw.match(/^Paths\\gamedirs\\(\d+)\\(path|deep_scan)=(.*)$/)
    if (!m) continue
    const [, idx, key, value] = m
    if (key === 'path') paths.set(idx, value.trim())
    else deep.set(idx, value.trim() === 'true')
  }
  return [...paths.entries()]
    .sort(([a], [b]) => Number(a) - Number(b))
    .filter(([, p]) => p && !VIRTUAL_DIRS.has(p.toUpperCase()))
    .map(([idx, p]) => ({ path: p, deepScan: deep.get(idx) ?? false }))
}

export function edenConfigPath(): string | null {
  const appData = process.env.APPDATA
  return appData ? join(appData, 'eden', 'config', 'qt-config.ini') : null
}

export async function readGameDirs(): Promise<GameDir[]> {
  const cfg = edenConfigPath()
  if (!cfg) return []
  try {
    return parseGameDirs(await readFile(cfg, 'utf8'))
  } catch {
    return []
  }
}

async function exists(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isFile()
  } catch {
    return false
  }
}

/** Busca eden.exe en las ubicaciones típicas (hasta 2 niveles de profundidad). */
export async function findEdenExe(): Promise<string | null> {
  const home = process.env.USERPROFILE ?? ''
  const roots = [
    join(home, 'Downloads'),
    join(home, 'Desktop'),
    join(home, 'Documents'),
    process.env.LOCALAPPDATA ?? '',
    process.env.ProgramFiles ?? 'C:\\Program Files',
    'C:\\Games'
  ].filter(Boolean)

  for (const root of roots) {
    const direct = join(root, 'eden.exe')
    if (await exists(direct)) return direct
    let entries: string[] = []
    try {
      entries = await readdir(root)
    } catch {
      continue
    }
    for (const e of entries.filter((n) => /eden/i.test(n))) {
      for (const candidate of [join(root, e, 'eden.exe'), join(root, e, 'bin', 'eden.exe')]) {
        if (await exists(candidate)) return candidate
      }
    }
  }
  return null
}

/* ---------- Actividad de juego (lo que Eden ya registra) ---------- */

function edenRoot(): string | null {
  const appData = process.env.APPDATA
  return appData ? join(appData, 'eden') : null
}

/**
 * Carpeta de datos de Eden: <exe>/user si es portable, si no %APPDATA%\eden.
 * Ahí están nand (partidas), load (mods), screenshots y config.
 */
export function edenDataRoot(exe: string | null): string | null {
  if (exe) {
    const user = join(dirname(exe), 'user')
    if (existsSync(user)) return user
  }
  return edenRoot()
}

/** Decodifica play_time/playtime.bin: entradas de 16 bytes (u64 Title ID, u64 segundos). */
export function parsePlayTime(buf: Buffer): Map<string, number> {
  const out = new Map<string, number>()
  for (let i = 0; i + 16 <= buf.length; i += 16) {
    const id = buf.readBigUInt64LE(i).toString(16).toUpperCase().padStart(16, '0')
    const secs = Number(buf.readBigUInt64LE(i + 8))
    if (secs > 0) out.set(id, (out.get(id) ?? 0) + secs)
  }
  return out
}

export async function readPlayTime(): Promise<Map<string, number>> {
  const root = edenRoot()
  if (!root) return new Map()
  try {
    return parsePlayTime(await readFile(join(root, 'play_time', 'playtime.bin')))
  } catch {
    return new Map()
  }
}

async function newestMtime(dir: string, depth = 0): Promise<number> {
  let newest = 0
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
    newest = (await stat(dir)).mtimeMs
  } catch {
    return 0
  }
  for (const e of entries) {
    const full = join(dir, e.name)
    if (e.isDirectory() && depth < 4) newest = Math.max(newest, await newestMtime(full, depth + 1))
    else if (e.isFile()) {
      try {
        newest = Math.max(newest, (await stat(full)).mtimeMs)
      } catch {
        // fichero bloqueado: se ignora
      }
    }
  }
  return newest
}

/**
 * Última vez jugado por Title ID, deducida de la fecha del guardado más reciente
 * en nand/user/save/0000000000000000/<usuario>/<TitleID>/.
 */
export async function readLastSaves(): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  const root = edenRoot()
  if (!root) return out
  const base = join(root, 'nand', 'user', 'save', '0000000000000000')
  let users: string[] = []
  try {
    users = await readdir(base)
  } catch {
    return out
  }
  for (const u of users) {
    let titles: string[] = []
    try {
      titles = await readdir(join(base, u))
    } catch {
      continue
    }
    for (const t of titles) {
      if (!/^[0-9A-Fa-f]{16}$/.test(t)) continue
      const id = t.toUpperCase()
      const m = await newestMtime(join(base, u, t))
      if (m > (out.get(id) ?? 0)) out.set(id, m)
    }
  }
  return out
}
