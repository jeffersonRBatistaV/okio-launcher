import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/**
 * Que Eden abra (y pase a pantalla completa) en la pantalla donde está Okio.
 *
 * Eden (Qt) abre en la pantalla donde estuvo la última vez, guardada en
 * config/window_state.ini con QWidget::saveGeometry, y la pantalla completa cae en esa misma.
 * Antes de lanzarlo, Okio reescribe esa geometría: número de pantalla de Qt y rectángulos dentro
 * de la pantalla de Okio, conservando el tamaño y si estaba maximizada. Eden guarda la geometría
 * en píxeles físicos, así que todo aquí va en píxeles físicos.
 *
 * Todo es puro salvo placeEdenWindow (que lee y escribe el fichero), para poder probarlo.
 */

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** La pantalla de destino: su índice en el orden de Qt, sus límites y su área útil (sin la barra de tareas). */
export interface TargetScreen {
  index: number
  bounds: Rect
  work: Rect
}

const MAGIC = 0x1d9d0cb

/* ---------- Valores @ByteArray(...) de QSettings ---------- */

const isHex = (c: string) => /^[0-9a-fA-F]$/.test(c)

/** Deshace el escapado de QSettings (\xHH, \0, \a, \n…) de un @ByteArray. */
export function unescapeQt(s: string): Buffer {
  const out: number[] = []
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '\\') {
      out.push(s.charCodeAt(i) & 0xff)
      continue
    }
    const c = s[++i]
    if (c === 'x') {
      let h = ''
      while (i + 1 < s.length && isHex(s[i + 1])) h += s[++i]
      out.push(parseInt(h || '0', 16) & 0xff)
    } else if (c >= '0' && c <= '7') {
      let o = c
      while (i + 1 < s.length && s[i + 1] >= '0' && s[i + 1] <= '7') o += s[++i]
      out.push(parseInt(o, 8) & 0xff)
    } else {
      const simple: Record<string, number> = { a: 7, b: 8, f: 12, n: 10, r: 13, t: 9, v: 11 }
      out.push(simple[c] ?? (c ?? '').charCodeAt(0))
    }
  }
  return Buffer.from(out)
}

/** Escapa bytes como lo hace QSettings al escribir un @ByteArray. */
export function escapeQt(b: Buffer): string {
  const names: Record<number, string> = { 0: '\\0', 7: '\\a', 8: '\\b', 12: '\\f', 10: '\\n', 13: '\\r', 9: '\\t', 11: '\\v' }
  let out = ''
  let escapeNextIfHex = false
  for (const ch of b) {
    const c = String.fromCharCode(ch)
    if (escapeNextIfHex && isHex(c)) {
      out += `\\x${ch.toString(16)}`
      continue
    }
    escapeNextIfHex = false
    if (names[ch]) {
      out += names[ch]
      escapeNextIfHex = ch === 0
    } else if (c === '"' || c === '\\') {
      out += `\\${c}`
    } else if (ch <= 0x1f || ch >= 0x7f) {
      out += `\\x${ch.toString(16)}`
      escapeNextIfHex = true
    } else out += c
  }
  return out
}

/** Lee una clave @ByteArray de un .ini de QSettings (el valor puede ir entre comillas). */
export function readIniBytes(ini: string, key: string): Buffer | null {
  const m = ini.match(new RegExp(`^${key}=(.*)$`, 'm'))
  if (!m) return null
  let v = m[1].trimEnd()
  if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1)
  const inner = v.match(/^@ByteArray\((.*)\)$/)
  return inner ? unescapeQt(inner[1]) : null
}

/** Sustituye el valor de una clave @ByteArray; entre comillas si lleva , ; = como QSettings. */
export function writeIniBytes(ini: string, key: string, bytes: Buffer): string {
  const value = `@ByteArray(${escapeQt(bytes)})`
  const quoted = /[,;=]/.test(value) ? `"${value}"` : value
  return ini.replace(new RegExp(`^${key}=.*$`, 'm'), () => `${key}=${quoted}`)
}

/* ---------- Geometría de QWidget::saveGeometry ---------- */

/** Rectángulo de Qt: izquierda, arriba, derecha, abajo (inclusivos). */
type QRect = [number, number, number, number]

export interface Geometry {
  major: number
  minor: number
  frame: QRect
  normal: QRect
  screen: number
  maximized: number
  fullScreen: number
  screenWidth?: number
  geometry?: QRect
}

export function parseGeometry(b: Buffer): Geometry | null {
  if (b.length < 4 + 4 + 32 + 4 + 2 || b.readUInt32BE(0) !== MAGIC) return null
  let o = 4
  const u16 = () => ((o += 2), b.readUInt16BE(o - 2))
  const i32 = () => ((o += 4), b.readInt32BE(o - 4))
  const rect = (): QRect => [i32(), i32(), i32(), i32()]
  const major = u16()
  const minor = u16()
  if (major < 1 || major > 3) return null
  const g: Geometry = { major, minor, frame: rect(), normal: rect(), screen: i32(), maximized: b[o++], fullScreen: b[o++] }
  if (major > 1) g.screenWidth = i32()
  if (major > 2) g.geometry = rect()
  return o <= b.length ? g : null
}

export function serializeGeometry(g: Geometry): Buffer {
  const parts: number[] = []
  const u16 = (v: number) => parts.push((v >> 8) & 0xff, v & 0xff)
  const i32 = (v: number) => parts.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff)
  const rect = (r: QRect) => r.forEach(i32)
  i32(MAGIC)
  u16(g.major)
  u16(g.minor)
  rect(g.frame)
  rect(g.normal)
  i32(g.screen)
  parts.push(g.maximized & 0xff, g.fullScreen & 0xff)
  if (g.major > 1) i32(g.screenWidth ?? 0)
  if (g.major > 2) rect(g.geometry ?? g.normal)
  return Buffer.from(parts)
}

const valid = (r: QRect) => r[2] >= r[0] && r[3] >= r[1]
const inside = (r: QRect, a: Rect) => r[0] >= a.x && r[1] >= a.y && r[2] < a.x + a.width && r[3] < a.y + a.height

/** Lleva un rectángulo a la misma posición relativa dentro de otra área, encogiéndolo si no cabe. */
function moveRect(r: QRect, from: Rect | null, to: Rect): QRect {
  if (!valid(r)) return r
  const w = Math.min(r[2] - r[0] + 1, to.width)
  const h = Math.min(r[3] - r[1] + 1, to.height)
  // Misma posición relativa si se sabe de qué pantalla venía; si no, centrado.
  const fx = from && from.width > w ? (r[0] - from.x) / (from.width - w) : 0.5
  const fy = from && from.height > h ? (r[1] - from.y) / (from.height - h) : 0.5
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  const x = Math.round(to.x + clamp(fx) * (to.width - w))
  const y = Math.round(to.y + clamp(fy) * (to.height - h))
  return [x, y, x + w - 1, y + h - 1]
}

/**
 * La misma geometría, pero en la pantalla de destino. Devuelve null si ya está ahí (no hace
 * falta escribir nada). `screens` son las áreas útiles de todas las pantallas en el orden de Qt,
 * para saber de cuál venía.
 */
export function retarget(g: Geometry, target: TargetScreen, screens: Rect[]): Geometry | null {
  const from = screens[g.screen] ?? null
  const main = g.geometry ?? g.normal
  if (g.screen === target.index && (!valid(main) || inside(main, target.bounds))) return null
  const work = target.work
  const normal = moveRect(g.normal, from, work)
  const geometry = g.geometry && moveRect(g.geometry, from, work)
  // El marco va desplazado igual que el área cliente: borde y barra de título alrededor.
  const ref = g.geometry ?? g.normal
  const moved = geometry ?? normal
  const dx = valid(ref) ? moved[0] - ref[0] : 0
  const dy = valid(ref) ? moved[1] - ref[1] : 0
  const frame: QRect = valid(g.frame) ? [g.frame[0] + dx, g.frame[1] + dy, g.frame[2] + dx, g.frame[3] + dy] : g.frame
  return { ...g, frame, normal, geometry, screen: target.index, screenWidth: target.bounds.width }
}

/* ---------- El fichero ---------- */

/** window_state.ini de Eden: junto a eden.exe si es portable (carpeta user), si no en %APPDATA%. */
export function edenWindowStatePath(exe: string): string | null {
  const portable = join(dirname(exe), 'user')
  if (existsSync(portable)) return join(portable, 'config', 'window_state.ini')
  const appData = process.env.APPDATA
  return appData ? join(appData, 'eden', 'config', 'window_state.ini') : null
}

/** Reescribe la geometría guardada de Eden para que abra en la pantalla de destino. Nunca lanza. */
export async function placeEdenWindow(exe: string, target: TargetScreen, screens: Rect[]): Promise<boolean> {
  const file = edenWindowStatePath(exe)
  if (!file) return false
  try {
    const before = await readFile(file, 'latin1')
    let ini = before
    for (const key of ['geometry', 'geometryRenderWindow']) {
      const bytes = readIniBytes(ini, key)
      const g = bytes && parseGeometry(bytes)
      const next = g && retarget(g, target, screens)
      if (next) ini = writeIniBytes(ini, key, serializeGeometry(next))
    }
    if (ini === before) return false
    await writeFile(file, ini, 'latin1')
    return true
  } catch {
    // Sin fichero (Eden nunca se abrió) o ilegible: Eden abre donde quiera.
    return false
  }
}
