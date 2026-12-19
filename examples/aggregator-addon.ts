/**
 * Addon agregador para Zipert, al estilo de Torrentio: reúne en un único addon
 * las fuentes de varios addons HTTP compatibles (cada uno, un "proveedor").
 *
 *   node examples/aggregator-addon.ts <puerto> <urlProveedor> [urlProveedor...]
 *   node examples/aggregator-addon.ts 7100 http://localhost:7000 https://mi-addon.example
 *
 * En Zipert → Addons, instala:  http://localhost:7100/manifest.json
 *
 * Reenvía las descargas directas (https o localhost) y las fuentes torrent
 * (infoHash o magnet) de los proveedores que le indiques; Zipert vuelve a
 * validar todo lo que devuelve el agregador.
 */
import { createServer } from 'node:http'

const TIMEOUT_MS = 10_000
const MAX_METAS = 200

interface Provider {
  base: string
  name: string
  catalogs: { id: string; name: string }[]
  resources: string[]
  idPrefixes: string[]
}

function isLocal(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1'
}

/** Normaliza la URL de un proveedor y exige https (o http a localhost). */
function allowedBase(input: string): string {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    throw new Error(`URL no válida: ${input}`)
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal(url.hostname))) {
    throw new Error(`El proveedor debe usar https: ${input}`)
  }
  url.hash = ''
  url.search = ''
  return url.toString().replace(/\/manifest\.json$/, '').replace(/\/+$/, '')
}

/** https, o http solo hacia esta misma máquina (igual que valida la app). */
function allowedDownloadUrl(u: unknown): u is string {
  if (typeof u !== 'string') return false
  try {
    const url = new URL(u)
    if (url.protocol === 'https:') return true
    return url.protocol === 'http:' && isLocal(url.hostname)
  } catch {
    return false
  }
}

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`)
  return res.json()
}

function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
}

/** Lee el manifest de cada proveedor; si uno falla, se avisa y se omite. */
async function loadProviders(bases: string[]): Promise<Provider[]> {
  const providers: Provider[] = []
  for (const base of bases) {
    try {
      const m = await getJson(`${base}/manifest.json`)
      if (!m || typeof m.id !== 'string' || typeof m.name !== 'string') {
        throw new Error('manifest.json sin id o name')
      }
      providers.push({
        base,
        name: String(m.name),
        resources: strList(m.resources),
        catalogs: Array.isArray(m.catalogs)
          ? m.catalogs
              .filter((c: any) => c && typeof c.id === 'string' && typeof c.name === 'string')
              .map((c: any) => ({ id: String(c.id), name: String(c.name) }))
          : [],
        idPrefixes: strList(m.idPrefixes)
      })
    } catch (err) {
      console.warn(`Proveedor omitido (${base}): ${String(err)}`)
    }
  }
  return providers
}

const port = Number(process.argv[2])
const providerArgs = process.argv.slice(3)
if (!Number.isInteger(port) || port <= 0 || port > 65535 || providerArgs.length === 0) {
  console.error('Uso: node examples/aggregator-addon.ts <puerto> <urlProveedor> [urlProveedor...]')
  process.exit(1)
}

function json(res: import('node:http').ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

async function main(): Promise<void> {
  const providers = await loadProviders(providerArgs.map(allowedBase))
  if (providers.length === 0) {
    console.error('Ningún proveedor respondió. Comprueba las URLs.')
    process.exit(1)
  }

  const idPrefixes = [...new Set(['01', ...providers.flatMap((p) => p.idPrefixes)])]

  /** Busca en todos los catálogos de todos los proveedores y deduplica por id. */
  async function catalog(search?: string): Promise<any[]> {
    const q = search?.trim()
    const perProvider = await Promise.all(
      providers.map(async (p) => {
        if (!p.resources.includes('catalog') || p.catalogs.length === 0) return []
        const batches = await Promise.all(
          p.catalogs.map((c) =>
            getJson(`${p.base}/catalog/${encodeURIComponent(c.id)}.json${q ? `?search=${encodeURIComponent(q)}` : ''}`)
              .then((d) => (Array.isArray(d?.metas) ? d.metas : []))
              .catch(() => [])
          )
        )
        return batches.flat()
      })
    )
    const seen = new Set<string>()
    const metas: any[] = []
    for (const m of perProvider.flat()) {
      if (!m || typeof m.id !== 'string' || typeof m.name !== 'string' || seen.has(m.id)) continue
      seen.add(m.id)
      metas.push(m)
    }
    return metas.slice(0, MAX_METAS)
  }

  /** Pide la ficha a cada proveedor y devuelve la primera que llegue. */
  async function meta(id: string): Promise<any | null> {
    const found = await Promise.all(
      providers
        .filter((p) => p.resources.includes('meta'))
        .map((p) => getJson(`${p.base}/meta/${encodeURIComponent(id)}.json`).then((d) => d?.meta ?? null).catch(() => null))
    )
    return found.find(Boolean) ?? null
  }

  /** Junta las fuentes de todos los proveedores, con el nombre por delante. */
  async function sources(id: string): Promise<any[]> {
    const rows = await Promise.all(
      providers.map(async (p) => {
        if (!p.resources.includes('source')) return []
        try {
          const d = await getJson(`${p.base}/source/${encodeURIComponent(id)}.json`)
          const list = Array.isArray(d?.sources) ? d.sources : []
          return list
            .map((s: any): any => {
              if (!s || typeof s !== 'object') return null
              const name = `${p.name}: ${typeof s.name === 'string' && s.name ? s.name : 'Descarga'}`
              const torrent =
                (typeof s.infoHash === 'string' && s.infoHash) ||
                (typeof s.url === 'string' && /^magnet:/i.test(s.url.trim()))
              if (torrent) {
                return {
                  name,
                  infoHash: typeof s.infoHash === 'string' && s.infoHash ? s.infoHash : undefined,
                  url: typeof s.url === 'string' && /^magnet:/i.test(s.url.trim()) ? s.url : undefined,
                  fileName: typeof s.fileName === 'string' && s.fileName ? s.fileName : undefined,
                  fileIdx: typeof s.fileIdx === 'number' && Number.isInteger(s.fileIdx) && s.fileIdx >= 0 ? s.fileIdx : undefined,
                  trackers: strList(s.trackers).length ? strList(s.trackers) : undefined,
                  sources: strList(s.sources).length ? strList(s.sources) : undefined,
                  description: typeof s.description === 'string' && s.description ? s.description : undefined,
                  size: typeof s.size === 'number' && s.size > 0 ? s.size : undefined
                }
              }
              if (!allowedDownloadUrl(s.url) || typeof s.fileName !== 'string' || !s.fileName) return null
              return {
                name,
                url: s.url,
                fileName: String(s.fileName),
                size: typeof s.size === 'number' && s.size > 0 ? s.size : undefined,
                extract: typeof s.extract === 'string' && s.extract ? s.extract : undefined
              }
            })
            .filter(Boolean)
        } catch {
          return []
        }
      })
    )
    const seen = new Set<string>()
    const out: any[] = []
    for (const s of rows.flat()) {
      const key = `${s.url ?? s.infoHash}:${s.fileIdx ?? ''}`
      if (!s.url && !s.infoHash) continue
      if (seen.has(key)) continue
      seen.add(key)
      out.push(s)
    }
    return out
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://localhost:${port}`)
    const path = decodeURIComponent(url.pathname)
    try {
      if (path === '/manifest.json') {
        return json(res, 200, {
          id: 'example.aggregator',
          name: 'Agregador',
          version: '1.0.0',
          description: `Fuentes de ${providers.map((p) => p.name).join(', ')}`,
          resources: ['catalog', 'meta', 'source'],
          catalogs: [{ id: 'todo', name: 'Agregado (todos los proveedores)' }],
          idPrefixes
        })
      }
      if (path === '/catalog/todo.json') {
        return json(res, 200, { metas: await catalog(url.searchParams.get('search') ?? undefined) })
      }
      let m = path.match(/^\/meta\/(.+)\.json$/)
      if (m) {
        const found = await meta(m[1])
        return found ? json(res, 200, { meta: found }) : json(res, 404, { meta: null })
      }
      m = path.match(/^\/source\/(.+)\.json$/)
      if (m) return json(res, 200, { sources: await sources(m[1]) })
      json(res, 404, { error: 'ruta desconocida' })
    } catch (err) {
      json(res, 500, { error: String(err) })
    }
  })

  server.listen(port, '127.0.0.1', () => {
    const names = providers.map((p) => `${p.name} (${p.base})`).join(', ')
    console.log(`Addon "Agregador" en http://localhost:${port}/manifest.json`)
    console.log(`Proveedores: ${names}`)
  })
}

void main().catch((err) => {
  console.error(String(err))
  process.exit(1)
})
