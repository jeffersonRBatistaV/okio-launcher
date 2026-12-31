import { t } from '../shared/i18n.ts'
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

/** Repositorio público de Okio y sus releases. */
export const APP_REPO = 'jeffersonRBatistaV/okio-launcher'
export const APP_RELEASES_API = `https://api.github.com/repos/${APP_REPO}/releases?per_page=20`
export const APP_RELEASES_PAGE = `https://github.com/${APP_REPO}/releases`

const USER_AGENT = 'Okio'

export interface AppVersion {
  major: number
  minor: number
  patch: number
  /** Identificadores de versión previa: alpha.1 → ["alpha", "1"]. */
  pre: string[]
}

export interface AppRelease {
  /** Versión sin la "v" del tag (0.1.0-alpha.1). */
  version: string
  url: string
  fileName: string
  publishedAt: string
  releaseUrl: string
}

/** "v0.1.0-alpha.1", "0.1.0", "v1.2.3-rc.1" → { major, minor, patch, pre }. */
export function parseAppVersion(s: string): AppVersion | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(s).trim())
  if (!m) return null
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre: m[4] ? m[4].split(/[.-]/).filter(Boolean) : []
  }
}

/** Compara versiones con semver (alpha/beta/rc van antes que la final). */
export function compareAppVersions(a: string, b: string): number {
  const va = parseAppVersion(a)
  const vb = parseAppVersion(b)
  if (!va || !vb) return 0
  for (const k of ['major', 'minor', 'patch'] as const) {
    if (va[k] !== vb[k]) return va[k] < vb[k] ? -1 : 1
  }
  if (!va.pre.length && !vb.pre.length) return 0
  if (!va.pre.length) return 1
  if (!vb.pre.length) return -1
  const len = Math.max(va.pre.length, vb.pre.length)
  for (let i = 0; i < len; i++) {
    const x = va.pre[i]
    const y = vb.pre[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    const xn = /^\d+$/.test(x)
    const yn = /^\d+$/.test(y)
    if (xn && yn) {
      if (Number(x) !== Number(y)) return Number(x) < Number(y) ? -1 : 1
    } else if (xn) {
      return -1
    } else if (yn) {
      return 1
    } else if (x !== y) {
      return x < y ? -1 : 1
    }
  }
  return 0
}

function assetPattern(arch: string): RegExp {
  const a = arch === 'arm64' ? 'arm64' : 'x64'
  return new RegExp(`^Okio-Setup-.+-${a}\\.exe$`)
}

/** Última release publicada (incluye alpha/beta) con el instalador de Windows. */
export function pickAppRelease(releases: unknown, arch: string): AppRelease | null {
  if (!Array.isArray(releases)) return null
  const pattern = assetPattern(arch)
  const valid = releases
    .filter((r) => {
      if (!r || typeof r !== 'object') return false
      const rel = r as Record<string, unknown>
      return !rel.draft && typeof rel.tag_name === 'string' && !!parseAppVersion(rel.tag_name)
    })
    .sort((a, b) => compareAppVersions(String((b as any).tag_name), String((a as any).tag_name)))
  for (const raw of valid) {
    const r = raw as Record<string, any>
    for (const a of Array.isArray(r.assets) ? r.assets : []) {
      if (typeof a?.name !== 'string' || !pattern.test(a.name)) continue
      let url: URL
      try {
        url = new URL(String(a.browser_download_url))
      } catch {
        continue
      }
      if (url.protocol !== 'https:' || url.hostname !== 'github.com') continue
      if (!url.pathname.startsWith(`/${APP_REPO}/releases/download/`)) continue
      return {
        version: String(r.tag_name).replace(/^v/i, ''),
        url: url.href,
        fileName: a.name,
        publishedAt: String(r.published_at ?? ''),
        releaseUrl: typeof r.html_url === 'string' ? r.html_url : APP_RELEASES_PAGE
      }
    }
  }
  return null
}

export async function latestAppRelease(arch: string, currentVersion: string): Promise<AppRelease | null> {
  const res = await fetch(APP_RELEASES_API, {
    headers: { 'User-Agent': `${USER_AGENT}/${currentVersion}`, Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(15_000)
  })
  // 404: el repositorio no es público (o aún no existe): no hay versiones que ofrecer.
  if (res.status === 404) return null
  if (res.status === 403 || res.status === 429) throw new Error(t('GitHub limita las consultas; prueba dentro de un rato'))
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return pickAppRelease(await res.json(), arch)
}

/** Descarga el instalador de la release y devuelve su ruta. */
export async function prepareAppUpdate(
  rel: AppRelease,
  baseDir: string,
  onProgress: (received: number, total: number) => void
): Promise<string> {
  await mkdir(baseDir, { recursive: true })
  const setup = join(baseDir, rel.fileName)
  const tmp = `${setup}.part`
  try {
    const res = await fetch(rel.url, {
      headers: { 'User-Agent': `${USER_AGENT}/${rel.version}` },
      signal: AbortSignal.timeout(10 * 60_000)
    })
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
    await pipeline(body, createWriteStream(tmp))
    if (total && received !== total) throw new Error(t('Descarga incompleta'))
    onProgress(received, total)
    await rm(setup, { force: true })
    await rename(tmp, setup)
    return setup
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => {})
    throw err
  }
}

function psQuote(s: string): string {
  return `'${s.replace(/'/g, "''")}'`
}

/** Script que espera a que cierre Okio, ejecuta el instalador en silencio y vuelve a abrirlo. */
export function buildUpdateScript(opts: { pid: number; installerPath: string; exeName?: string }): string {
  const exeName = opts.exeName ?? 'Okio.exe'
  const installer = psQuote(opts.installerPath)
  const exe = psQuote(exeName)
  return `$ErrorActionPreference = 'SilentlyContinue'
try { Wait-Process -Id ${Math.trunc(opts.pid)} -Timeout 60 } catch {}
Start-Sleep -Milliseconds 700
$installer = ${installer}
try { Start-Process -FilePath $installer -ArgumentList '/S' -Wait -ErrorAction Stop } catch {}
Start-Sleep -Seconds 2
$exeName = ${exe}
$candidates = @(
  (Join-Path $env:LOCALAPPDATA (Join-Path 'Programs\\Okio' $exeName)),
  (Join-Path $env:ProgramFiles (Join-Path 'Okio' $exeName))
)
foreach ($c in $candidates) {
  if (Test-Path -LiteralPath $c) { Start-Process -FilePath $c; break }
}
Remove-Item -LiteralPath $installer -Force
`
}

export function canSelfUpdate(execPath: string): boolean {
  return basename(execPath).toLowerCase() === 'okio.exe'
}
