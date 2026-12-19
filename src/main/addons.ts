import { t } from '../shared/i18n.ts'
import type { AddonCatalog, AddonManifest, AddonMeta, AddonResource, AddonSource } from '../shared/types.ts'
import { cleanTrackers, normalizeInfoHash, parseMagnet } from './magnet.ts'

/** Lo que el launcher necesita de un addon, sea HTTP o integrado. */
export interface AddonClient {
  readonly source: string
  readonly builtin: boolean
  manifest(): Promise<AddonManifest>
  catalog(catalogId: string, search?: string): Promise<AddonMeta[]>
  meta(id: string, type?: string): Promise<AddonMeta | null>
  sources(id: string, type?: string): Promise<AddonSource[]>
}

const TIMEOUT_MS = 15_000

/**
 * Normaliza la URL que pega el usuario a la URL base del addon.
 * Acepta ".../manifest.json" o la base. Solo https (o http a localhost, para desarrollo).
 */
export function normalizeAddonUrl(input: string): string {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    throw new Error(t('URL no válida'))
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new Error(t('El addon debe usar https'))
  }
  url.hash = ''
  url.search = ''
  return url.toString().replace(/\/manifest\.json$/, '').replace(/\/+$/, '')
}

function isHttps(u: unknown): u is string {
  return typeof u === 'string' && /^https:\/\//i.test(u)
}

/** https, o http solo hacia esta misma máquina (addons locales). */
export function isAllowedDownloadUrl(u: unknown): u is string {
  if (typeof u !== 'string') return false
  try {
    const url = new URL(u)
    if (url.protocol === 'https:') return true
    return url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')
  } catch {
    return false
  }
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v : undefined
}

function strList(v: unknown): string[] | undefined {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined
}

function foldText(v: string): string {
  return v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

/** Valida y limpia lo que devuelve un addon: es contenido de terceros. */
export function sanitizeMeta(m: any): AddonMeta | null {
  if (!m || typeof m !== 'object' || !str(m.id) || !str(m.name)) return null
  const meta: AddonMeta = {
    id: String(m.id),
    name: String(m.name).slice(0, 200),
    poster: isHttps(m.poster) ? m.poster : undefined,
    background: isHttps(m.background) ? m.background : undefined,
    description: str(m.description)?.slice(0, 5000),
    author: str(m.author),
    genres: strList(m.genres),
    releaseDate: str(m.releaseDate),
    screenshots: strList(m.screenshots)?.filter(isHttps).slice(0, 20),
    license: str(m.license),
    version: str(m.version)
  }
  const type = str(m.type)?.trim()
  if (type) meta.type = type.slice(0, 40)
  return meta
}

function baseName(v: string): string {
  return v.replace(/\\/g, '/').split('/').pop()?.trim() ?? ''
}

function torrentFileName(s: any, infoHash: string, magnetName?: string): string {
  const hint = s.behaviorHints && typeof s.behaviorHints === 'object' ? s.behaviorHints.filename : undefined
  for (const raw of [hint, s.fileName]) {
    if (typeof raw === 'string' && raw.trim()) {
      const name = baseName(raw)
      if (name) return name.slice(0, 200)
    }
  }
  if (typeof s.title === 'string') {
    const match = s.title.match(/[^\s\\/][^\\/\r\n]*\.(?:nsp|xci|nsz|xcz|nro|zip|rar|7z)\b/i)
    if (match) {
      const name = baseName(match[0])
      if (name) return name.slice(0, 200)
    }
  }
  if (magnetName) {
    const name = baseName(magnetName)
    if (name) return name.slice(0, 200)
  }
  return `${infoHash.slice(0, 16)}.torrent`
}

export function sanitizeSource(s: any): AddonSource | null {
  if (!s || typeof s !== 'object') return null
  const magnet = typeof s.url === 'string' && /^magnet:/i.test(s.url.trim()) ? parseMagnet(s.url) : null
  const infoHash = normalizeInfoHash(s.infoHash) ?? magnet?.infoHash ?? null
  if (infoHash) {
    const name = str(s.name) ?? str(s.title)?.split('\n')[0]?.trim() ?? 'Torrent'
    const trackers = cleanTrackers([
      ...(magnet?.trackers ?? []),
      ...(Array.isArray(s.sources) ? s.sources : []),
      ...(Array.isArray(s.trackers) ? s.trackers : [])
    ])
    const fileIdx = typeof s.fileIdx === 'number' && Number.isInteger(s.fileIdx) && s.fileIdx >= 0 ? s.fileIdx : undefined
    const description = str(s.description) ?? str(s.title)
    const out: AddonSource = {
      name: name.slice(0, 160),
      infoHash,
      fileName: torrentFileName(s, infoHash, magnet?.name)
    }
    if (fileIdx !== undefined) out.fileIdx = fileIdx
    if (trackers.length) out.trackers = trackers
    if (description) out.description = description.slice(0, 1000)
    if (typeof s.size === 'number' && s.size > 0) out.size = s.size
    return out
  }
  if (!isAllowedDownloadUrl(s.url)) return null
  let fileName = str(s.fileName)
  if (!fileName && s.behaviorHints && typeof s.behaviorHints === 'object') {
    const hint = s.behaviorHints.filename
    if (typeof hint === 'string' && hint.trim()) fileName = baseName(hint)
  }
  if (!fileName) {
    try {
      fileName = decodeURIComponent(new URL(s.url).pathname.split('/').pop() ?? '') || undefined
    } catch {
      fileName = undefined
    }
  }
  if (!fileName) return null
  return {
    name: str(s.name) ?? t('Descarga'),
    url: s.url,
    fileName,
    size: typeof s.size === 'number' && s.size > 0 ? s.size : undefined,
    extract: str(s.extract)
  }
}

export function sanitizeManifest(m: any): AddonManifest {
  if (!m || typeof m !== 'object' || !str(m.id) || !str(m.name)) {
    throw new Error(t('manifest.json no válido: faltan id o name'))
  }
  let stremio = false
  const resources: AddonResource[] = []
  if (Array.isArray(m.resources)) {
    for (const r of m.resources) {
      let raw: unknown = r
      if (r && typeof r === 'object') {
        stremio = true
        raw = r.name
      }
      if (typeof raw !== 'string') continue
      let mapped: AddonResource | null = null
      if (raw === 'stream') {
        stremio = true
        mapped = 'source'
      } else if (raw === 'catalog' || raw === 'meta' || raw === 'source') {
        mapped = raw
      }
      if (mapped && !resources.includes(mapped)) resources.push(mapped)
    }
  }
  const types = strList(m.types)
    ?.map((t) => t.trim())
    .filter(Boolean)
  if (Array.isArray(m.types)) stremio = true
  const catalogs: AddonCatalog[] = []
  if (Array.isArray(m.catalogs)) {
    for (const c of m.catalogs) {
      if (!c || typeof c !== 'object' || !str(c.id) || !str(c.name)) continue
      const rawId = String(c.id)
      const type = str(c.type)?.trim()
      if (type) stremio = true
      const catalog: AddonCatalog = { id: type ? `${type}:${rawId}` : rawId, name: String(c.name).slice(0, 160) }
      if (type) {
        catalog.type = type.slice(0, 40)
        catalog.remoteId = rawId
      }
      const extraNames: unknown[] = []
      if (Array.isArray(c.extra)) {
        for (const e of c.extra) {
          if (typeof e === 'string') extraNames.push(e)
          else if (e && typeof e === 'object') extraNames.push(e.name)
        }
      }
      if (Array.isArray(c.extraSupported)) extraNames.push(...c.extraSupported)
      const extra = strList(extraNames)
      if (extra?.length) catalog.extra = [...new Set(extra)]
      catalogs.push(catalog)
    }
  }
  const manifest: AddonManifest = {
    id: String(m.id),
    name: String(m.name).slice(0, 80),
    version: str(m.version) ?? '0.0.0',
    description: str(m.description)?.slice(0, 500),
    logo: isHttps(m.logo) ? m.logo : undefined,
    background: isHttps(m.background) ? m.background : undefined,
    resources,
    catalogs,
    idPrefixes: strList(m.idPrefixes)
  }
  if (types) manifest.types = [...new Set(types)]
  if (stremio) manifest.stremio = true
  return manifest
}

async function getJson(url: string): Promise<any> {
  let res: Response
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch (err) {
    const name = err instanceof Error ? err.name : ''
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new Error(t('El addon no respondió a tiempo ({0})', url))
    }
    let local = false
    try {
      const host = new URL(url).hostname
      local = host === 'localhost' || host === '127.0.0.1'
    } catch {}
    throw new Error(
      local
        ? t('No se pudo conectar con el addon. Comprueba que el servidor esté arrancado y en ese puerto.')
        : t('No se pudo conectar con el addon ({0})', url)
    )
  }
  if (!res.ok) throw new Error(t('HTTP {0} en {1}', res.status, url))
  try {
    return await res.json()
  } catch {
    throw new Error(t('El addon devolvió una respuesta que no es JSON ({0})', url))
  }
}

function defaultType(manifest: AddonManifest, id: string): string {
  if (manifest.types?.length) {
    if (manifest.types.includes('movie')) return 'movie'
    return manifest.types[0]
  }
  return id.startsWith('kitsu:') ? 'anime' : 'movie'
}

export class HttpAddon implements AddonClient {
  readonly builtin = false
  readonly source: string
  private cached: AddonManifest | null = null

  constructor(base: string) {
    this.source = normalizeAddonUrl(base)
  }

  async manifest(): Promise<AddonManifest> {
    this.cached ??= sanitizeManifest(await getJson(`${this.source}/manifest.json`))
    return this.cached
  }

  async catalog(catalogId: string, search?: string): Promise<AddonMeta[]> {
    const manifest = await this.manifest()
    if (manifest.stremio) {
      const catalog = manifest.catalogs.find((c) => c.id === catalogId)
      const type = catalog?.type ?? manifest.types?.[0] ?? 'movie'
      const remoteId = catalog?.remoteId ?? catalog?.id ?? catalogId
      const base = `${this.source}/catalog/${encodeURIComponent(type)}/${encodeURIComponent(remoteId)}`
      const canSearch = !!search && (catalog?.extra?.includes('search') ?? false)
      const url = canSearch ? `${base}/search=${encodeURIComponent(search!)}.json` : `${base}.json`
      const data = await getJson(url)
      let metas = (Array.isArray(data?.metas) ? data.metas : []).map(sanitizeMeta).filter(Boolean) as AddonMeta[]
      if (catalog?.type) {
        for (const meta of metas) meta.type ??= catalog.type
      }
      if (search && !canSearch) {
        const terms = foldText(search).split(/\s+/).filter(Boolean)
        metas = metas.filter((meta) => {
          const haystack = foldText(`${meta.name} ${meta.description ?? ''}`)
          return terms.every((term) => haystack.includes(term))
        })
      }
      return metas
    }
    const q = search ? `?search=${encodeURIComponent(search)}` : ''
    const data = await getJson(`${this.source}/catalog/${encodeURIComponent(catalogId)}.json${q}`)
    return (Array.isArray(data?.metas) ? data.metas : []).map(sanitizeMeta).filter(Boolean) as AddonMeta[]
  }

  async meta(id: string, type?: string): Promise<AddonMeta | null> {
    const manifest = await this.manifest()
    if (manifest.stremio) {
      const t = type?.trim() || defaultType(manifest, id)
      const data = await getJson(
        `${this.source}/meta/${encodeURIComponent(t)}/${encodeURIComponent(id)}.json`
      )
      return sanitizeMeta(data?.meta)
    }
    const data = await getJson(`${this.source}/meta/${encodeURIComponent(id)}.json`)
    return sanitizeMeta(data?.meta)
  }

  async sources(id: string, type?: string): Promise<AddonSource[]> {
    const manifest = await this.manifest()
    if (manifest.stremio) {
      const t = type?.trim() || defaultType(manifest, id)
      const data = await getJson(
        `${this.source}/stream/${encodeURIComponent(t)}/${encodeURIComponent(id)}.json`
      )
      const list = Array.isArray(data?.streams) ? data.streams : Array.isArray(data?.sources) ? data.sources : []
      return list.map(sanitizeSource).filter(Boolean) as AddonSource[]
    }
    const data = await getJson(`${this.source}/source/${encodeURIComponent(id)}.json`)
    return (Array.isArray(data?.sources) ? data.sources : []).map(sanitizeSource).filter(Boolean) as AddonSource[]
  }
}

export function acceptsId(manifest: AddonManifest, id: string, type?: string): boolean {
  if (!manifest.resources.includes('source')) return false
  if (type && manifest.types?.length && !manifest.types.includes(type)) return false
  const prefixes = manifest.idPrefixes ?? []
  if (prefixes.length) return prefixes.some((p) => id.startsWith(p))
  return !!manifest.stremio
}
