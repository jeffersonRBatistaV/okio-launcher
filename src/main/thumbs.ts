import { nativeImage, protocol } from 'electron'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * Miniaturas en caché: zthumb://i<0-31>/?u=<url https>&w=<ancho> (el host solo reparte la carga)
 * Las portadas de la eShop pesan ~1 MB a 1024 px; reducidas a 336 px pesan ~25 KB.
 * Se descargan una vez y se sirven desde disco.
 */
export const THUMB_SCHEME = 'zthumb'
const WIDTHS = [96, 336, 1280]
const inflight = new Map<string, Promise<Buffer | null>>()

/*
 * Como mucho 8 descargas a la vez, y la última pedida va primero (LIFO): al cambiar
 * de pantalla, las imágenes que tienes delante no esperan detrás de las de la anterior.
 */
const MAX_PARALLEL = 8
let running = 0
const waiting: (() => void)[] = []

async function slot<T>(task: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve))
  running++
  try {
    return await task()
  } finally {
    running--
    waiting.pop()?.()
  }
}

/** Imágenes locales que la interfaz puede pedir: capturas de Eden y portadas propias (ver main/index.ts). */
export const LOCAL_SCHEME = 'okio-local'

/** Electron solo admite una llamada: registra a la vez las miniaturas y las imágenes locales. */
export function registerThumbScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: THUMB_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
    { scheme: LOCAL_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }
  ])
}

async function build(src: string, width: number, file: string): Promise<Buffer | null> {
  try {
    return await readFile(file)
  } catch {
    // no está en caché
  }
  const original = await slot(async () => {
    const res = await fetch(src, { signal: AbortSignal.timeout(30_000) })
    return res.ok ? Buffer.from(await res.arrayBuffer()) : null
  })
  if (!original) return null
  const img = nativeImage.createFromBuffer(original)
  if (img.isEmpty()) return null
  const size = img.getSize()
  const out = size.width > width ? img.resize({ width, quality: 'good' }).toJPEG(82) : img.toJPEG(88)
  await writeFile(file, out)
  return out
}

export function handleThumbs(cacheDir: string): void {
  protocol.handle(THUMB_SCHEME, async (request) => {
    const url = new URL(request.url)
    const src = url.searchParams.get('u') ?? ''
    const asked = Number(url.searchParams.get('w') ?? 336)
    const width = WIDTHS.find((w) => w >= asked) ?? WIDTHS[WIDTHS.length - 1]
    if (!/^https:\/\//i.test(src)) return new Response(null, { status: 400 })
    const key = createHash('sha1').update(`${width}|${src}`).digest('hex')
    const file = join(cacheDir, `${key}.jpg`)
    let job = inflight.get(key)
    if (!job) {
      job = mkdir(cacheDir, { recursive: true })
        .then(() => build(src, width, file))
        .catch(() => null)
        .finally(() => inflight.delete(key))
      inflight.set(key, job)
    }
    const buf = await job
    if (!buf) return new Response(null, { status: 502 })
    return new Response(new Uint8Array(buf), {
      headers: { 'content-type': 'image/jpeg', 'cache-control': 'max-age=31536000, immutable' }
    })
  })
}

/* ---------- Tinte del juego ---------- */

const tints = new Map<string, string | null>()

/**
 * Elige el color "de marca" de una imagen BGRA pequeña: agrupa píxeles por tono y
 * se queda con el grupo con más peso, donde pesan más los colores saturados y de
 * luminosidad media. Los grises, negros y blancos casi no cuentan.
 */
export function pickTint(bgra: Buffer): string | null {
  const buckets = new Map<number, { w: number; r: number; g: number; b: number }>()
  for (let i = 0; i + 3 < bgra.length; i += 4) {
    const b = bgra[i] / 255
    const g = bgra[i + 1] / 255
    const r = bgra[i + 2] / 255
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const l = (max + min) / 2
    const d = max - min
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
    if (s < 0.25 || l < 0.12 || l > 0.9) continue
    let h = 0
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    const hue = Math.round(((h * 60 + 360) % 360) / 24) // 15 grupos de tono
    const w = s * s * (1 - Math.abs(l - 0.5) * 1.6)
    const cur = buckets.get(hue) ?? { w: 0, r: 0, g: 0, b: 0 }
    cur.w += w
    cur.r += r * w
    cur.g += g * w
    cur.b += b * w
    buckets.set(hue, cur)
  }
  const best = [...buckets.values()].sort((a, b) => b.w - a.w)[0]
  if (!best || best.w < 0.4) return null
  const hex = (v: number) => Math.round((v / best.w) * 255).toString(16).padStart(2, '0')
  return `#${hex(best.r)}${hex(best.g)}${hex(best.b)}`
}

export async function tintOf(src: string, cacheDir: string): Promise<string | null> {
  if (!/^https:\/\//i.test(src)) return null
  if (tints.has(src)) return tints.get(src)!
  const key = createHash('sha1').update(`96|${src}`).digest('hex')
  const file = join(cacheDir, `${key}.jpg`)
  await mkdir(cacheDir, { recursive: true })
  const buf = await build(src, 96, file).catch(() => null)
  let tint: string | null = null
  if (buf) {
    const img = nativeImage.createFromBuffer(buf)
    if (!img.isEmpty()) tint = pickTint(img.resize({ width: 16, height: 16, quality: 'good' }).toBitmap())
  }
  tints.set(src, tint)
  return tint
}
