/**
 * Addon de ejemplo para Okio: publica una carpeta local (tus volcados o tu
 * homebrew en otro disco) como catálogo + fuentes, con el protocolo de addons.
 *
 *   node examples/local-folder-addon.ts "D:\MisVolcados" [puerto]
 *
 * Luego en Okio → Addons, instala:  http://localhost:7000/manifest.json
 *
 * Rutas del protocolo:
 *   GET /manifest.json
 *   GET /catalog/{catalogId}.json?search=texto   → { metas: [...] }
 *   GET /meta/{id}.json                           → { meta: {...} }
 *   GET /source/{id}.json                         → { sources: [...] }
 * Los ids son el Title ID si el nombre lo lleva ("[0100…]"), o el nombre del fichero.
 */
import { createReadStream } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'

const folder = process.argv[2]
const port = Number(process.argv[3] ?? 7000)
if (!folder) {
  console.error('Uso: node examples/local-folder-addon.ts <carpeta> [puerto]')
  process.exit(1)
}

const EXTS = new Set(['.nsp', '.nsz', '.xci', '.xcz', '.nro'])
const base = `http://localhost:${port}`

interface Entry {
  id: string
  fileName: string
  size: number
}

async function entries(): Promise<Entry[]> {
  const out: Entry[] = []
  for (const name of await readdir(folder)) {
    if (!EXTS.has(extname(name).toLowerCase())) continue
    const st = await stat(join(folder, name))
    if (!st.isFile()) continue
    const tid = name.match(/\[([0-9A-Fa-f]{16})\]/)?.[1]?.toUpperCase()
    out.push({ id: tid ?? name, fileName: name, size: st.size })
  }
  return out
}

function niceName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').replace(/\s*\[.*$/, '').trim() || fileName
}

function toMeta(e: Entry) {
  return { id: e.id, name: niceName(e.fileName), description: e.fileName }
}

function json(res: import('node:http').ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', base)
  const path = decodeURIComponent(url.pathname)
  try {
    if (path === '/manifest.json') {
      return json(res, 200, {
        id: 'example.local-folder',
        name: 'Carpeta local',
        version: '1.0.0',
        description: `Ficheros de ${folder}`,
        resources: ['catalog', 'meta', 'source'],
        catalogs: [{ id: 'files', name: 'Carpeta local' }],
        // Acepta Title IDs de Switch: la ficha de un juego mostrará esta fuente si está aquí.
        idPrefixes: ['01']
      })
    }
    let m = path.match(/^\/catalog\/([^/]+)\.json$/)
    if (m) {
      const q = (url.searchParams.get('search') ?? '').toLowerCase()
      const list = (await entries()).filter((e) => !q || e.fileName.toLowerCase().includes(q))
      return json(res, 200, { metas: list.map(toMeta) })
    }
    m = path.match(/^\/meta\/(.+)\.json$/)
    if (m) {
      const e = (await entries()).find((x) => x.id === m![1])
      return e ? json(res, 200, { meta: toMeta(e) }) : json(res, 404, { meta: null })
    }
    m = path.match(/^\/source\/(.+)\.json$/)
    if (m) {
      const e = (await entries()).find((x) => x.id === m![1])
      const sources = e
        ? [{ name: 'Carpeta local', url: `${base}/files/${encodeURIComponent(e.fileName)}`, fileName: e.fileName, size: e.size }]
        : []
      return json(res, 200, { sources })
    }
    m = path.match(/^\/files\/([^/\\]+)$/)
    if (m) {
      // Solo ficheros que están en el listado: nada de rutas arbitrarias.
      const e = (await entries()).find((x) => x.fileName === m![1])
      if (!e) return json(res, 404, { error: 'no encontrado' })
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': e.size })
      return void createReadStream(join(folder, e.fileName)).pipe(res)
    }
    json(res, 404, { error: 'ruta desconocida' })
  } catch (err) {
    json(res, 500, { error: String(err) })
  }
})

server.listen(port, '127.0.0.1', () => {
  console.log(`Addon "Carpeta local" en ${base}/manifest.json  (sirviendo ${folder})`)
})
