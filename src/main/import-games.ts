import { createReadStream, createWriteStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, isAbsolute } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Transform } from 'node:stream'

/** Extensiones de juego que Okio reconoce al escanear. */
export const GAME_EXTS = ['.nsp', '.nsz', '.xci', '.xcz']

export function isGameFile(path: string): boolean {
  return GAME_EXTS.includes(extname(path).toLowerCase())
}

/** Está `path` dentro de `dir` (o es `dir`)? */
export function isInside(path: string, dir: string): boolean {
  const rel = relative(dir.toLowerCase(), path.toLowerCase())
  return rel === '' || (!!rel && !rel.startsWith('..') && !isAbsolute(rel))
}

/** Una carpeta que escanea Okio; sin deepScan solo cuentan los ficheros que están justo dentro. */
export interface ScannedDir {
  path: string
  deepScan: boolean
}

function scannedBy(path: string, d: ScannedDir): boolean {
  if (!d.path) return false
  return d.deepScan ? isInside(path, d.path) : relative(dirname(path).toLowerCase(), d.path.toLowerCase()) === ''
}

export interface ImportStep {
  from: string
  to: string
}

export interface ImportPlan {
  copy: ImportStep[]
  /** Ya estaban en una carpeta que Okio escanea (o ya copiados con el mismo tamaño). */
  already: string[]
  /** No son juegos (.nsp, .nsz, .xci, .xcz). */
  ignored: string[]
}

/**
 * Decide qué copiar a `dest`. Lo que ya está en una carpeta escaneada no se copia; si en `dest`
 * hay un fichero con el mismo nombre y tamaño se da por copiado, y si el tamaño es otro se
 * añade « (2)», « (3)»… al nombre. `sizeOf` devuelve null si el fichero no existe.
 */
export function planImport(
  paths: string[],
  dest: string,
  scanned: ScannedDir[],
  sizeOf: (path: string) => number | null
): ImportPlan {
  const plan: ImportPlan = { copy: [], already: [], ignored: [] }
  const taken = new Set<string>()
  for (const from of paths) {
    if (!isGameFile(from)) {
      plan.ignored.push(from)
      continue
    }
    if ([{ path: dest, deepScan: true }, ...scanned].some((d) => scannedBy(from, d))) {
      plan.already.push(from)
      continue
    }
    const size = sizeOf(from)
    const ext = extname(from)
    const stem = basename(from, ext)
    let to = join(dest, basename(from))
    let n = 1
    let same = false
    while (taken.has(to.toLowerCase()) || sizeOf(to) !== null) {
      if (!taken.has(to.toLowerCase()) && sizeOf(to) === size) {
        same = true
        break
      }
      n++
      to = join(dest, `${stem} (${n})${ext}`)
    }
    if (same) {
      plan.already.push(from)
      continue
    }
    taken.add(to.toLowerCase())
    plan.copy.push({ from, to })
  }
  return plan
}

/** Copia un fichero avisando del porcentaje copiado (0–100) como mucho cada `everyMs`. */
export async function copyWithProgress(from: string, to: string, onPercent: (p: number) => void, everyMs = 500): Promise<void> {
  const total = (await stat(from)).size
  let done = 0
  let last = 0
  const count = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      done += chunk.length
      const now = Date.now()
      if (now - last >= everyMs) {
        last = now
        onPercent(total ? Math.floor((done / total) * 100) : 100)
      }
      cb(null, chunk)
    }
  })
  await pipeline(createReadStream(from, { highWaterMark: 1 << 20 }), count, createWriteStream(to))
}
