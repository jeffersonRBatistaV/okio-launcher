import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { GameMod } from '../shared/types.ts'

/*
 * Mods de Eden: cada mod es una carpeta en load/<TitleID>/<nombre>/ (con exefs, romfs…).
 * Los desactivados se apuntan en qt-config.ini, sección [DisabledAddOns], por Title ID en decimal:
 *
 *   [DisabledAddOns]
 *   size=1
 *   1\title_id\default=false
 *   1\title_id=72057594037993472
 *   1\disabled\size=1
 *   1\disabled\1\d\default=false
 *   1\disabled\1\d=Nombre del mod
 *
 * Eden reescribe qt-config.ini al cerrarse: solo se toca con Eden cerrado.
 */

const TITLE_RE = /^[0-9A-F]{16}$/

export function modsDir(dataRoot: string, titleId: string): string {
  return join(dataRoot, 'load', titleId.toUpperCase())
}

/** Carpetas de mods de un juego (nombre y si tiene algo dentro). */
export async function listModFolders(dataRoot: string, titleId: string): Promise<string[]> {
  if (!TITLE_RE.test(titleId.toUpperCase())) return []
  let entries
  try {
    entries = await readdir(modsDir(dataRoot, titleId), { withFileTypes: true })
  } catch {
    return []
  }
  const out: string[] = []
  for (const e of entries) {
    if (!e.isDirectory()) continue
    // Eden ignora las carpetas vacías: no se muestran.
    try {
      const inner = await readdir(join(modsDir(dataRoot, titleId), e.name))
      if (inner.length) out.push(e.name)
    } catch {
      // sin permiso: se ignora
    }
  }
  return out.sort((a, b) => a.localeCompare(b, 'es'))
}

export function titleIdToDecimal(titleId: string): string {
  return BigInt(`0x${titleId}`).toString(10)
}

type Section = { start: number; end: number }

/** Líneas de la sección [DisabledAddOns] (sin la cabecera), o null si no existe. */
function findSection(lines: string[]): Section | null {
  const start = lines.findIndex((l) => l.trim() === '[DisabledAddOns]')
  if (start < 0) return null
  let end = start + 1
  while (end < lines.length && !/^\s*\[.*\]\s*$/.test(lines[end])) end++
  return { start, end }
}

/** Lee [DisabledAddOns]: Title ID decimal → nombres desactivados. */
export function parseDisabledAddOns(ini: string): Map<string, string[]> {
  const lines = ini.split(/\r?\n/)
  const out = new Map<string, string[]>()
  const sec = findSection(lines)
  if (!sec) return out
  const ids = new Map<string, string>()
  const names = new Map<string, Map<string, string>>()
  for (const line of lines.slice(sec.start + 1, sec.end)) {
    let m = line.match(/^(\d+)\\title_id=(\d+)\s*$/)
    if (m) {
      ids.set(m[1], m[2])
      continue
    }
    m = line.match(/^(\d+)\\disabled\\(\d+)\\d=(.*)$/)
    if (m) {
      const list = names.get(m[1]) ?? new Map<string, string>()
      list.set(m[2], m[3])
      names.set(m[1], list)
    }
  }
  for (const [i, id] of ids) {
    const list = names.get(i)
    const sorted = list ? [...list.entries()].sort((a, b) => Number(a[0]) - Number(b[0])).map(([, v]) => v) : []
    out.set(id, [...(out.get(id) ?? []), ...sorted])
  }
  return out
}

function serializeSection(map: Map<string, string[]>): string[] {
  const out = ['[DisabledAddOns]', `size=${map.size}`]
  let i = 1
  for (const [id, names] of map) {
    out.push(`${i}\\title_id\\default=false`, `${i}\\title_id=${id}`, `${i}\\disabled\\size=${names.length}`)
    names.forEach((n, j) => out.push(`${i}\\disabled\\${j + 1}\\d\\default=false`, `${i}\\disabled\\${j + 1}\\d=${n}`))
    i++
  }
  return out
}

/** Devuelve qt-config.ini con un mod activado o desactivado para un juego. El resto del fichero no cambia. */
export function setAddOnDisabled(ini: string, titleId: string, name: string, disabled: boolean): string {
  const nl = ini.includes('\r\n') ? '\r\n' : '\n'
  const lines = ini.split(/\r?\n/)
  const map = parseDisabledAddOns(ini)
  const id = titleIdToDecimal(titleId)
  const list = (map.get(id) ?? []).filter((n) => n !== name)
  if (disabled) list.push(name)
  map.set(id, list)
  const section = serializeSection(map)
  const sec = findSection(lines)
  if (sec) {
    // Se conservan las líneas en blanco que había antes de la sección siguiente.
    const tail = lines.slice(sec.start + 1, sec.end)
    let blanks = 0
    while (blanks < tail.length && tail[tail.length - 1 - blanks].trim() === '') blanks++
    lines.splice(sec.start, sec.end - sec.start, ...section, ...Array<string>(blanks).fill(''))
  } else {
    lines.unshift(...section, '')
  }
  return lines.join(nl)
}

/** Mods de un juego con su estado, a partir de las carpetas y qt-config.ini. */
export async function listMods(dataRoot: string, ini: string, titleId: string): Promise<GameMod[]> {
  const folders = await listModFolders(dataRoot, titleId)
  if (!folders.length) return []
  const disabled = new Set(parseDisabledAddOns(ini).get(titleIdToDecimal(titleId.toUpperCase())) ?? [])
  const out: GameMod[] = []
  for (const name of folders) {
    let parts: string[] = []
    try {
      parts = (await readdir(join(modsDir(dataRoot, titleId), name))).filter((p) => /^(exefs|romfs|romfs_ext|cheats)$/i.test(p))
    } catch {
      // se muestra sin detalle
    }
    let mtime = 0
    try {
      mtime = (await stat(join(modsDir(dataRoot, titleId), name))).mtimeMs
    } catch {
      // sin fecha
    }
    out.push({ name, enabled: !disabled.has(name), parts, addedAt: mtime || null })
  }
  return out
}
