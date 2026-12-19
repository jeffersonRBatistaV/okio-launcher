import { t } from '../shared/i18n.ts'
import { mkdir, open, writeFile } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import { inflateRawSync } from 'node:zlib'

export interface ZipEntry {
  name: string
  method: number
  compressedSize: number
  size: number
  localOffset: number
}

/** Lee el directorio central de un zip (sin zip64). */
export async function listZip(path: string): Promise<ZipEntry[]> {
  const fh = await open(path, 'r')
  try {
    const { size } = await fh.stat()
    const tailLen = Math.min(size, 65557)
    const tail = Buffer.alloc(tailLen)
    await fh.read(tail, 0, tailLen, size - tailLen)
    let eocd = -1
    for (let i = tailLen - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === 0x06054b50) {
        eocd = i
        break
      }
    }
    if (eocd < 0) throw new Error(t('No es un zip válido'))
    const count = tail.readUInt16LE(eocd + 10)
    const cdSize = tail.readUInt32LE(eocd + 12)
    const cdOffset = tail.readUInt32LE(eocd + 16)
    if (cdOffset === 0xffffffff) throw new Error(t('Zip64 no soportado'))
    const cd = Buffer.alloc(cdSize)
    await fh.read(cd, 0, cdSize, cdOffset)
    const entries: ZipEntry[] = []
    let p = 0
    for (let i = 0; i < count; i++) {
      if (cd.readUInt32LE(p) !== 0x02014b50) throw new Error(t('Directorio central corrupto'))
      const method = cd.readUInt16LE(p + 10)
      const compressedSize = cd.readUInt32LE(p + 20)
      const size = cd.readUInt32LE(p + 24)
      const nameLen = cd.readUInt16LE(p + 28)
      const extraLen = cd.readUInt16LE(p + 30)
      const commentLen = cd.readUInt16LE(p + 32)
      const localOffset = cd.readUInt32LE(p + 42)
      const name = cd.toString('utf8', p + 46, p + 46 + nameLen)
      entries.push({ name, method, compressedSize, size, localOffset })
      p += 46 + nameLen + extraLen + commentLen
    }
    return entries
  } finally {
    await fh.close()
  }
}

/** Lee y descomprime los datos de una entrada. */
async function readEntry(zipPath: string, entry: ZipEntry): Promise<Buffer> {
  if (entry.size > 2 ** 31) throw new Error(t('Entrada demasiado grande'))
  const fh = await open(zipPath, 'r')
  try {
    const lh = Buffer.alloc(30)
    await fh.read(lh, 0, 30, entry.localOffset)
    if (lh.readUInt32LE(0) !== 0x04034b50) throw new Error(t('Cabecera local corrupta'))
    const dataStart = entry.localOffset + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28)
    const data = Buffer.alloc(entry.compressedSize)
    await fh.read(data, 0, entry.compressedSize, dataStart)
    let out: Buffer
    if (entry.method === 0) out = data
    else if (entry.method === 8) out = inflateRawSync(data)
    else throw new Error(t('Método de compresión {0} no soportado', entry.method))
    if (out.length !== entry.size) throw new Error(t('Tamaño extraído incorrecto'))
    return out
  } finally {
    await fh.close()
  }
}

/** Extrae una entrada (por nombre exacto, sin "/" inicial) a destPath. */
export async function extractEntry(zipPath: string, entryName: string, destPath: string): Promise<void> {
  const wanted = entryName.replace(/^\/+/, '')
  const entry = (await listZip(zipPath)).find((e) => e.name === wanted)
  if (!entry) throw new Error(t('"{0}" no está en el zip', wanted))
  await writeFile(destPath, await readEntry(zipPath, entry))
}

/**
 * Ruta de destino de una entrada dentro de destDir, o null si se saldría de ella
 * (rutas absolutas, "..", unidades de Windows).
 */
export function entryTarget(destDir: string, name: string): string | null {
  const clean = name.replace(/\\/g, '/')
  if (!clean || clean.startsWith('/') || /^[a-z]:/i.test(clean) || clean.split('/').includes('..')) return null
  const root = resolve(destDir)
  const target = resolve(root, clean)
  return target.startsWith(root + sep) ? target : null
}

/** Extrae el zip entero en destDir. Rechaza el zip si alguna entrada se sale de la carpeta. */
export async function extractAll(zipPath: string, destDir: string): Promise<void> {
  const entries = await listZip(zipPath)
  const targets = entries.map((e) => ({ e, target: entryTarget(destDir, e.name) }))
  const bad = targets.find((t) => !t.target)
  if (bad) throw new Error(t('Ruta no válida en el zip: {0}', bad.e.name))
  await mkdir(destDir, { recursive: true })
  for (const { e, target } of targets) {
    if (e.name.endsWith('/')) {
      await mkdir(target!, { recursive: true })
      continue
    }
    await mkdir(dirname(target!), { recursive: true })
    await writeFile(target!, await readEntry(zipPath, e))
  }
}
