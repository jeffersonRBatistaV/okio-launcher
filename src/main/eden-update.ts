import { t } from '../shared/i18n.ts'
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, readdir, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { extractAll } from './zip.ts'

/** Releases oficiales de Eden (Forgejo). */
export const RELEASES_API = 'https://git.eden-emu.dev/api/v1/repos/eden-emu/eden/releases?limit=10'
export const RELEASES_PAGE = 'https://git.eden-emu.dev/eden-emu/eden/releases'
/** Solo se descarga desde los servidores del proyecto. */
const ALLOWED_HOSTS = new Set(['stable.eden-emu.dev', 'git.eden-emu.dev'])

export interface EdenRelease {
  version: string
  url: string
  fileName: string
  publishedAt: string
}

/** "v0.2.1" o "v0.2.0-rc2" → [0, 2, 1, rc] (una versión final va por delante de sus rc). */
export function parseVersion(s: string): number[] | null {
  const m = /v?(\d+)\.(\d+)\.(\d+)(?:-rc(\d+))?/i.exec(s)
  if (!m) return null
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] ? Number(m[4]) : Infinity]
}

export function compareVersions(a: string, b: string): number {
  const va = parseVersion(a)
  const vb = parseVersion(b)
  if (!va || !vb) return 0
  for (let i = 0; i < 4; i++) if (va[i] !== vb[i]) return va[i] < vb[i] ? -1 : 1
  return 0
}

/** Nombre del zip de Windows que corresponde a esta arquitectura. */
function assetPattern(arch: string): RegExp {
  return arch === 'arm64'
    ? /^Eden-Windows-v\d+\.\d+\.\d+-arm64-clang-standard\.zip$/
    : /^Eden-Windows-v\d+\.\d+\.\d+-amd64-msvc-standard\.zip$/
}

/** La release estable más reciente con zip para Windows (sin borradores ni rc). */
export function pickRelease(releases: unknown, arch: string): EdenRelease | null {
  if (!Array.isArray(releases)) return null
  const pattern = assetPattern(arch)
  const stable = releases
    .filter((r) => r && !r.draft && !r.prerelease && typeof r.tag_name === 'string' && /^v\d+\.\d+\.\d+$/.test(r.tag_name))
    .sort((a, b) => compareVersions(b.tag_name, a.tag_name))
  for (const r of stable) {
    for (const a of Array.isArray(r.assets) ? r.assets : []) {
      if (typeof a?.name !== 'string' || !pattern.test(a.name)) continue
      let url: URL
      try {
        url = new URL(String(a.browser_download_url))
      } catch {
        continue
      }
      if (url.protocol !== 'https:' || !ALLOWED_HOSTS.has(url.hostname)) continue
      return { version: r.tag_name, url: url.href, fileName: a.name, publishedAt: String(r.published_at ?? '') }
    }
  }
  return null
}

export async function latestRelease(): Promise<EdenRelease | null> {
  const res = await fetch(RELEASES_API, { signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return pickRelease(await res.json(), process.arch)
}

/** Versión deducida de la ruta: "...\Eden-Windows-v0.2.1-amd64...\eden.exe" o "...\eden\v0.2.1\eden.exe". */
export function versionFromPath(exePath: string): string | null {
  const m = /(?:^|[\\/-])(v\d+\.\d+\.\d+(?:-rc\d+)?)(?=[\\/-]|$)/i.exec(dirname(exePath))
  return m ? m[1].toLowerCase() : null
}

/** Eden en modo portable guarda la configuración y las partidas en "user" junto al exe. */
export function isPortable(exePath: string): boolean {
  return existsSync(join(dirname(exePath), 'user'))
}

/**
 * Descarga e instala una release en baseDir/<versión>. Devuelve la ruta del nuevo eden.exe.
 * La configuración y las partidas están en %APPDATA%\eden, así que se conservan.
 */
export async function installRelease(
  rel: EdenRelease,
  baseDir: string,
  onProgress: (received: number, total: number) => void
): Promise<string> {
  const dir = join(baseDir, rel.version)
  const zip = join(baseDir, `${rel.version}.part.zip`)
  const staging = join(baseDir, `${rel.version}.tmp`)
  await mkdir(baseDir, { recursive: true })
  try {
    const res = await fetch(rel.url)
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
    const total = Number(res.headers.get('content-length')) || 0
    let received = 0
    let last = 0
    const body = Readable.fromWeb(res.body as never)
    body.on('data', (chunk: Buffer) => {
      received += chunk.length
      if (Date.now() - last > 250) {
        last = Date.now()
        onProgress(received, total)
      }
    })
    await pipeline(body, createWriteStream(zip))
    if (total && received !== total) throw new Error(t('Descarga incompleta'))
    onProgress(received, total)
    await rm(staging, { recursive: true, force: true })
    await extractAll(zip, staging)
    if (!existsSync(join(staging, 'eden.exe'))) throw new Error(t('El zip no contiene eden.exe'))
    await rm(dir, { recursive: true, force: true })
    await rename(staging, dir)
    return join(dir, 'eden.exe')
  } finally {
    await rm(zip, { force: true })
    await rm(staging, { recursive: true, force: true })
  }
}

/** Borra las versiones gestionadas por Okio salvo la indicada. Si una está en uso, se deja. */
export async function removeOldVersions(baseDir: string, keep: string): Promise<void> {
  let names: string[] = []
  try {
    names = await readdir(baseDir)
  } catch {
    return
  }
  for (const n of names) {
    if (n === keep || !/^v\d+\.\d+\.\d+/.test(n)) continue
    await rm(join(baseDir, n), { recursive: true, force: true }).catch(() => {})
  }
}
