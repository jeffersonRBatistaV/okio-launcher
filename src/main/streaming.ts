import { t } from '../shared/i18n.ts'
import { dirname } from 'node:path'
import { isIP } from 'node:net'
import type { NetworkInterfaceInfo } from 'node:os'

/** Nombre exacto de la entrada de Okio en la lista de apps de Sunshine. */
export const OKIO_APP_NAME = 'Okio'
export const SUNSHINE_RELEASES_API = 'https://api.github.com/repos/SunshineStream/Sunshine/releases?per_page=15'
/** Driver del mando virtual que usa Sunshine para recibir los controles del móvil. */
export const VIGEM_RELEASES_API = 'https://api.github.com/repos/nefarius/ViGEmBus/releases/latest'
export const SUNSHINE_PANEL_URL = 'https://localhost:47990'
export const SUNSHINE_PORT = 47990
/** Solo se descarga desde los servidores de GitHub. */
const ALLOWED_HOSTS = new Set(['github.com', 'objects.githubusercontent.com'])

/** Entrada de Sunshine tal y como se guarda en apps.json. */
export interface SunshineApp {
  name: string
  cmd: string
  'working-dir': string
  'image-path': string
  output: string
  detached: boolean
  'auto-detach': boolean
  'wait-all': boolean
  elevated: boolean
  'prep-cmd': unknown[]
  [key: string]: unknown
}

export interface SunshineRelease {
  version: string
  url: string
  fileName: string
  publishedAt: string
}

export type MergeResult = { ok: true; text: string; changed: boolean } | { ok: false; error: string }

/** Cómo está la entrada de Okio en apps.json. */
export type OkioEntryState = 'missing' | 'current' | 'outdated' | 'unknown'

/** true si los argumentos con los que se abrió Okio piden el modo móvil. */
export function isStreamArg(argv: string[]): boolean {
  return argv.includes('--stream')
}

/**
 * Entrecomilla un argumento como espera Windows (reglas de CommandLineToArgvW):
 * comillas y barras invertidas finales se escapan para no romper el comando.
 */
export function quoteArg(arg: string): string {
  if (arg && !/[\s"]/.test(arg)) return arg
  let out = '"'
  let slashes = 0
  for (const ch of arg) {
    if (ch === '\\') {
      slashes++
      continue
    }
    if (ch === '"') {
      out += '\\'.repeat(slashes * 2 + 1) + '"'
      slashes = 0
      continue
    }
    out += '\\'.repeat(slashes) + ch
    slashes = 0
  }
  out += '\\'.repeat(slashes * 2) + '"'
  return out
}

/**
 * Comando con el que Sunshine abre Okio en modo móvil. Empaquetado es Okio.exe --stream;
 * sin empaquetar (desarrollo), electron.exe <carpeta de la app> --stream.
 */
export function buildOkioApp(opts: { exe: string; appPath: string; packaged: boolean; imagePath: string }): SunshineApp {
  const { exe, appPath, packaged, imagePath } = opts
  return {
    name: OKIO_APP_NAME,
    cmd: packaged ? `${quoteArg(exe)} --stream` : `${quoteArg(exe)} ${quoteArg(appPath)} --stream`,
    'working-dir': packaged ? dirname(exe) : appPath,
    'image-path': imagePath,
    output: '',
    detached: true,
    'auto-detach': true,
    'wait-all': true,
    elevated: false,
    'prep-cmd': []
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Mete (o sustituye) la entrada "Okio" en el texto de apps.json sin tocar las demás apps
 * ni el resto de claves. Si el JSON está roto devuelve error y no se escribe nada.
 */
export function mergeOkioApp(existing: string | null | undefined, app: SunshineApp): MergeResult {
  let raw: unknown = { env: {}, apps: [] }
  if (existing && existing.trim()) {
    try {
      raw = JSON.parse(existing)
    } catch {
      return { ok: false, error: t('apps.json no es un JSON válido; no se ha tocado') }
    }
  }
  if (!isRecord(raw)) return { ok: false, error: t('apps.json no tiene el formato esperado') }
  const apps = raw.apps ?? []
  if (!Array.isArray(apps)) return { ok: false, error: t('apps.json no tiene una lista "apps"') }
  const idx = apps.findIndex((a) => isRecord(a) && a.name === OKIO_APP_NAME)
  if (idx >= 0 && JSON.stringify(apps[idx]) === JSON.stringify(app)) {
    return { ok: true, text: String(existing ?? ''), changed: false }
  }
  const next = idx >= 0 ? apps.map((a, i) => (i === idx ? app : a)) : [...apps, app]
  const out = { ...raw, apps: next }
  return { ok: true, text: JSON.stringify(out, null, 2) + '\n', changed: true }
}

/** Estado de la entrada "Okio" en el texto de apps.json. */
export function okioEntryState(existing: string | null | undefined, expectedCmd?: string): OkioEntryState {
  if (existing == null || !existing.trim()) return 'missing'
  let raw: unknown
  try {
    raw = JSON.parse(existing)
  } catch {
    return 'unknown'
  }
  if (!isRecord(raw)) return 'unknown'
  const apps = raw.apps
  if (!Array.isArray(apps)) return 'unknown'
  const entry = apps.find((a) => isRecord(a) && a.name === OKIO_APP_NAME)
  if (!entry) return 'missing'
  if (expectedCmd && (entry as Record<string, unknown>).cmd !== expectedCmd) return 'outdated'
  return 'current'
}

/** "v2025.122.0" → [2025, 122, 0]; null si no parece una versión. */
export function parseSunshineVersion(s: string): number[] | null {
  const m = /^v?(\d+(?:\.\d+)*)$/i.exec(s.trim())
  return m ? m[1].split('.').map(Number) : null
}

export function compareSunshineVersions(a: string, b: string): number {
  const va = parseSunshineVersion(a)
  const vb = parseSunshineVersion(b)
  if (!va || !vb) return 0
  for (let i = 0; i < Math.max(va.length, vb.length); i++) {
    const x = va[i] ?? 0
    const y = vb[i] ?? 0
    if (x !== y) return x < y ? -1 : 1
  }
  return 0
}

const SUNSHINE_MSI = /^sunshine-windows-(?:amd64|x64)(?:-installer)?\.msi$/i

/** La release estable más reciente con instalador MSI para Windows x64. */
export function pickSunshineMsi(releases: unknown): SunshineRelease | null {
  if (!Array.isArray(releases)) return null
  const stable = releases
    .filter((r) => isRecord(r) && !r.draft && !r.prerelease && typeof r.tag_name === 'string' && parseSunshineVersion(r.tag_name))
    .sort((a, b) => compareSunshineVersions(String((b as Record<string, unknown>).tag_name), String((a as Record<string, unknown>).tag_name)))
  for (const r of stable) {
    const rec = r as Record<string, unknown>
    const assets = Array.isArray(rec.assets) ? rec.assets : []
    for (const a of assets) {
      if (!isRecord(a) || typeof a.name !== 'string' || !SUNSHINE_MSI.test(a.name)) continue
      let url: URL
      try {
        url = new URL(String(a.browser_download_url))
      } catch {
        continue
      }
      if (url.protocol !== 'https:' || !ALLOWED_HOSTS.has(url.hostname)) continue
      return { version: String(rec.tag_name), url: url.href, fileName: a.name, publishedAt: String(rec.published_at ?? '') }
    }
  }
  return null
}

const VIGEM_EXE = /^ViGEmBus_(?:Setup_)?(\d+(?:\.\d+)*)_[^/]+\.exe$/i

export interface VigemRelease {
  version: string
  url: string
  fileName: string
}

/** Instalador de ViGEmBus de la última release (solo desde GitHub). */
export function pickVigemInstaller(release: unknown): VigemRelease | null {
  if (!isRecord(release)) return null
  const tag = typeof release.tag_name === 'string' ? release.tag_name : ''
  const assets = Array.isArray(release.assets) ? release.assets : []
  for (const a of assets) {
    if (!isRecord(a) || typeof a.name !== 'string') continue
    const m = VIGEM_EXE.exec(a.name)
    if (!m) continue
    let url: URL
    try {
      url = new URL(String(a.browser_download_url))
    } catch {
      continue
    }
    if (url.protocol !== 'https:' || !ALLOWED_HOSTS.has(url.hostname)) continue
    return { version: parseSunshineVersion(tag) ? tag.replace(/^v/i, '') : m[1], url: url.href, fileName: a.name }
  }
  return null
}

function lanRank(ip: string): number {
  if (ip.startsWith('192.168.')) return 0
  if (ip.startsWith('10.')) return 1
  if (/^172\.(?:1[6-9]|2\d|3[01])\./.test(ip)) return 2
  return 3
}

/** IPv4 de la red local (sin loopback ni APIPA), las direcciones privadas primero. */
export function lanAddresses(ifaces: Record<string, NetworkInterfaceInfo[] | undefined> | undefined): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const list of Object.values(ifaces ?? {})) {
    for (const info of list ?? []) {
      const family = String(info.family)
      if (family !== 'IPv4' && family !== '4') continue
      if (info.internal) continue
      if (isIP(info.address) !== 4 || info.address.startsWith('169.254.')) continue
      if (seen.has(info.address)) continue
      seen.add(info.address)
      out.push(info.address)
    }
  }
  return out.sort((a, b) => lanRank(a) - lanRank(b) || a.localeCompare(b))
}
