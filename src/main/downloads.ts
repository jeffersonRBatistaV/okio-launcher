import { retranslate, t } from '../shared/i18n.ts'
import { createWriteStream } from 'node:fs'
import { mkdir, readFile, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { AddonMeta, AddonSource, DownloadProgress, DownloadState } from '../shared/types.ts'
import { isAllowedDownloadUrl } from './addons.ts'
import { downloadTorrent, type TorrentStatus } from './torrent.ts'
import { extractEntry } from './zip.ts'

/** Un elemento descargado desde un addon. */
export interface InstalledItem {
  key: string
  addon: string
  metaId: string
  name: string
  poster?: string
  background?: string
  description?: string
  author?: string
  path: string
  installedAt: string
}

/** Nombre de fichero o carpeta seguro en Windows (sin rutas ni caracteres reservados). */
export function safeName(name: string): string {
  const cleaned = (name.replace(/\\/g, '/').split('/').pop() ?? '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 150)
  return cleaned || 'descarga'
}

export function itemKey(addon: string, metaId: string): string {
  return `addon:${addon}#${metaId}`
}

/** Descargas HTTP que se ejecutan a la vez; el resto espera en la cola. */
export const MAX_ACTIVE = 2

/**
 * Cómo seguir una descarga según la respuesta del servidor.
 * Con 206 y el rango pedido se añade al .part; con 200 se empieza de cero.
 * Devuelve null si la respuesta no sirve.
 */
export function resumePlan(
  status: number,
  contentRange: string | null,
  contentLength: string | null,
  offset: number
): { append: boolean; start: number; total: number } | null {
  if (status === 200) return { append: false, start: 0, total: Number(contentLength) || 0 }
  if (status !== 206) return null
  const m = /^bytes (\d+)-(\d+)\/(\d+|\*)$/i.exec((contentRange ?? '').trim())
  if (!m || Number(m[1]) !== offset) return null
  return { append: offset > 0, start: offset, total: m[3] === '*' ? 0 : Number(m[3]) }
}

/** Validador para If-Range: un ETag fuerte o, si no hay, Last-Modified. */
export function rangeValidator(etag: string | null, lastModified: string | null): string | undefined {
  if (etag && !etag.startsWith('W/')) return etag
  return lastModified ?? undefined
}

/** Torrents que se descargan a la vez; tienen su propia cola, aparte de la HTTP. */
export const MAX_ACTIVE_TORRENTS = 2

/** Siguientes descargas HTTP que pueden empezar: las primeras en cola, sin pasar del máximo. */
export function nextToStart<T extends { state: DownloadState; torrent: boolean }>(jobs: T[], max = MAX_ACTIVE): T[] {
  return startable(jobs.filter((j) => !j.torrent), max)
}

/** Lo mismo para los torrents. */
export function nextTorrentsToStart<T extends { state: DownloadState; torrent: boolean }>(
  jobs: T[],
  max = MAX_ACTIVE_TORRENTS
): T[] {
  return startable(jobs.filter((j) => j.torrent), max)
}

function startable<T extends { state: DownloadState }>(jobs: T[], max: number): T[] {
  const running = jobs.filter((j) => j.state === 'downloading' || j.state === 'extracting').length
  return jobs.filter((j) => j.state === 'queued').slice(0, Math.max(0, max - running))
}

/** Texto corto de la fase de un torrent; null cuando simplemente descarga. */
export function torrentDetail(s: TorrentStatus): string | null {
  switch (s.phase) {
    case 'metadata':
      return t('Buscando el torrent…')
    case 'checking':
      return t('Comprobando lo descargado {0} %', Math.floor((s.checked ?? 0) * 100))
    case 'peers':
      return t('Buscando peers…')
    default:
      return null
  }
}

interface Job {
  key: string
  addon: string
  meta: AddonMeta
  src: AddonSource
  torrent: boolean
  state: DownloadState
  received: number
  total: number
  speed: number
  error?: string
  /** ETag o Last-Modified de la primera respuesta, para reanudar con If-Range. */
  validator?: string
  abort?: AbortController
  homebrewKey?: string
  finishedAt?: number
  peers?: number
  detail?: string
}

/** Lo que se guarda en disco para seguir tras cerrar la app. */
type SavedJob = Pick<Job, 'key' | 'addon' | 'meta' | 'src' | 'state' | 'received' | 'total' | 'validator' | 'error'>

const UNFINISHED: DownloadState[] = ['queued', 'downloading', 'paused', 'extracting', 'error']

export class Downloads {
  private dir: string
  private items: InstalledItem[] = []
  private jobs = new Map<string, Job>()
  /** Avisos de progreso hacia la ventana. */
  onProgress: (p: DownloadProgress) => void = () => {}
  /** Una descarga ha terminado y su fichero ya está en la carpeta. */
  onDone: (item: InstalledItem) => void = () => {}

  constructor(dir: string) {
    this.dir = dir
  }

  get folder(): string {
    return this.dir
  }

  private get dbPath(): string {
    return join(this.dir, 'okio-installed.json')
  }

  private get queuePath(): string {
    return join(this.dir, 'okio-queue.json')
  }

  async load(): Promise<void> {
    try {
      this.items = JSON.parse(await readFile(this.dbPath, 'utf8'))
    } catch {
      this.items = []
    }
    try {
      const saved: SavedJob[] = JSON.parse(await readFile(this.queuePath, 'utf8'))
      for (const s of saved) {
        if (!s?.key || !s.src) continue
        const torrent = !!s.src.infoHash
        if (!torrent && (!s.src.url || !isAllowedDownloadUrl(s.src.url))) continue
        // Lo que estaba en marcha al cerrar vuelve a la cola y sigue desde el .part.
        const state: DownloadState = s.state === 'downloading' || s.state === 'extracting' ? 'queued' : s.state
        if (!UNFINISHED.includes(state)) continue
        this.jobs.set(s.key, { ...s, state, torrent, speed: 0 })
      }
    } catch {
      // Sin cola guardada.
    }
  }

  /** Arranca la cola guardada. Se llama cuando ya hay a quién avisar. */
  start(): void {
    this.pump()
  }

  list(): InstalledItem[] {
    return this.items
  }

  /** Estado de todas las descargas de esta sesión y las pendientes de otras. */
  queue(): DownloadProgress[] {
    return [...this.jobs.values()].map((j) => this.progressOf(j))
  }

  /** Olvida los elementos descargados cuyo fichero ya no está (se borró desde la biblioteca). */
  async forget(paths: string[]): Promise<void> {
    const gone = new Set(paths.map((p) => p.toLowerCase()))
    const next = this.items.filter((i) => !gone.has(i.path.toLowerCase()))
    const removed = this.items.length - next.length
    this.items = next
    const installed = new Set(next.map((i) => i.key))
    const finished = [...this.jobs.values()].filter((j) => j.state === 'done' && !installed.has(j.key))
    if (!removed && !finished.length) return
    if (removed) await writeFile(this.dbPath, JSON.stringify(this.items, null, 2))
    for (const job of finished) {
      this.jobs.delete(job.key)
      this.onProgress({ ...this.progressOf(job), state: 'removed' })
    }
    if (finished.length) await this.persist()
  }

  find(addon: string, metaId: string): InstalledItem | undefined {
    return this.items.find((i) => i.addon === addon && i.metaId === metaId)
  }

  /** Añade una descarga a la cola. Devuelve su clave sin esperar a que termine. */
  async enqueue(addon: string, meta: AddonMeta, src: AddonSource): Promise<string> {
    const key = itemKey(addon, meta.id)
    const torrent = !!src.infoHash
    if (!torrent && !isAllowedDownloadUrl(src.url)) throw new Error(t('Solo se admiten descargas https'))
    const prev = this.jobs.get(key)
    const sameSource = (j: Job) =>
      torrent ? j.torrent && j.src.infoHash?.toLowerCase() === src.infoHash?.toLowerCase() : !j.torrent && j.src.url === src.url
    if (prev && (prev.state === 'paused' || prev.state === 'error') && sameSource(prev)) {
      // Volver a pedir la misma descarga la reanuda.
      this.resume(key)
      return key
    }
    if (prev && prev.state !== 'done' && prev.state !== 'error') throw new Error(t('Ya está en Descargas'))
    // Otra fuente para el mismo juego: lo que quedara a medias de la anterior se tira.
    if (prev && prev.state === 'error') await this.discard(prev)
    const job: Job = { key, addon, meta, src, torrent, state: 'queued', received: 0, total: src.size ?? 0, speed: 0 }
    // Al final del orden de la cola.
    this.jobs.delete(key)
    this.jobs.set(key, job)
    await this.persist()
    this.emit(job)
    this.pump()
    return key
  }

  pause(key: string): void {
    const job = this.jobs.get(key)
    if (!job) return
    if (job.state === 'queued') {
      job.state = 'paused'
      this.emit(job)
      void this.persist()
    } else if (job.state === 'downloading') {
      job.state = 'paused'
      job.abort?.abort()
    }
  }

  /** Reanuda una descarga pausada o reintenta una con error. */
  resume(key: string): void {
    const job = this.jobs.get(key)
    if (!job || (job.state !== 'paused' && job.state !== 'error')) return
    job.state = 'queued'
    job.error = undefined
    job.detail = undefined
    this.emit(job)
    void this.persist()
    this.pump()
  }

  async cancel(key: string): Promise<void> {
    const job = this.jobs.get(key)
    if (!job || job.state === 'done' || job.state === 'extracting') return
    const running = job.state === 'downloading'
    job.state = 'canceled'
    this.jobs.delete(key)
    if (running) job.abort?.abort()
    else await this.discard(job)
    this.onProgress({ ...this.progressOf(job), state: 'removed' })
    await this.persist()
  }

  /** Quita de la lista las descargas terminadas. */
  clearFinished(): void {
    for (const job of [...this.jobs.values()]) {
      if (job.state !== 'done') continue
      this.jobs.delete(job.key)
      this.onProgress({ ...this.progressOf(job), state: 'removed' })
    }
  }

  private folderOf(job: Job): string {
    return join(this.dir, safeName(job.meta.name))
  }

  private isZip(job: Job): boolean {
    return !job.torrent && !!job.src.extract && !!job.src.url && new URL(job.src.url).pathname.toLowerCase().endsWith('.zip')
  }

  private tmpPath(job: Job): string {
    return join(this.folderOf(job), `.${safeName(job.src.fileName)}.part${this.isZip(job) ? '.zip' : ''}`)
  }

  /** Borra el .part de una descarga cancelada, y su carpeta si se queda vacía. */
  private async discard(job: Job): Promise<void> {
    await rm(this.tmpPath(job), { force: true })
    await rm(this.statePath(job), { force: true })
    await rmdir(this.folderOf(job)).catch(() => {})
  }

  /** Torrents: metadatos y piezas ya escritas, para reanudar sin empezar de cero. */
  private statePath(job: Job): string {
    return `${this.tmpPath(job)}.state.json`
  }

  private progressOf(job: Job): DownloadProgress {
    return {
      key: job.key,
      name: job.meta.name,
      poster: job.meta.poster,
      fileName: job.src.fileName,
      received: job.received,
      total: job.total,
      speed: job.speed,
      state: job.state,
      error: job.error && retranslate(job.error),
      pausable: job.state !== 'extracting',
      peers: job.torrent ? job.peers ?? 0 : undefined,
      detail: job.detail,
      torrent: job.torrent,
      homebrewKey: job.homebrewKey,
      finishedAt: job.finishedAt
    }
  }

  private emit(job: Job): void {
    this.onProgress(this.progressOf(job))
  }

  private async persist(): Promise<void> {
    const saved: SavedJob[] = [...this.jobs.values()]
      .filter((j) => UNFINISHED.includes(j.state))
      .map(({ key, addon, meta, src, state, received, total, validator, error }) => ({
        key,
        addon,
        meta,
        src,
        state,
        received,
        total,
        validator,
        error
      }))
    try {
      await mkdir(this.dir, { recursive: true })
      await writeFile(this.queuePath, JSON.stringify(saved, null, 2))
    } catch {
      // Si no se puede guardar, la cola solo dura esta sesión.
    }
  }

  private pump(): void {
    const all = [...this.jobs.values()]
    for (const job of nextToStart(all)) void this.runHttp(job)
    for (const job of nextTorrentsToStart(all)) void this.runTorrent(job)
  }

  private async runHttp(job: Job): Promise<void> {
    job.state = 'downloading'
    job.speed = 0
    job.abort = new AbortController()
    this.emit(job)
    const tmpPath = this.tmpPath(job)
    try {
      await mkdir(this.folderOf(job), { recursive: true })
      await this.fetchTo(job, tmpPath, job.abort.signal)
      const finalPath = join(this.folderOf(job), safeName(job.src.fileName))
      if (this.isZip(job)) {
        job.state = 'extracting'
        this.emit(job)
        await extractEntry(tmpPath, job.src.extract!, finalPath)
        await rm(tmpPath, { force: true })
      } else {
        await rm(finalPath, { force: true })
        await rename(tmpPath, finalPath)
      }
      await this.finish(job, finalPath)
    } catch (err) {
      const state = job.state as DownloadState
      if (state === 'canceled') {
        await this.discard(job)
      } else if (state === 'paused') {
        // El .part se queda para reanudar.
        job.speed = 0
        this.emit(job)
      } else {
        // El .part se queda: "Reintentar" sigue desde donde se cortó.
        job.state = 'error'
        job.speed = 0
        job.error = String(err).replace(/^Error: /, '')
        this.emit(job)
      }
    } finally {
      job.abort = undefined
      await this.persist()
      this.pump()
    }
  }

  /** Descarga job.src.url en tmpPath, siguiendo desde lo que ya haya en el .part. */
  private async fetchTo(job: Job, tmpPath: string, signal: AbortSignal): Promise<void> {
    let offset = (await stat(tmpPath).catch(() => null))?.size ?? 0
    const request = () => {
      const headers: Record<string, string> = {}
      if (offset > 0) {
        headers.Range = `bytes=${offset}-`
        if (job.validator) headers['If-Range'] = job.validator
      }
      return fetch(job.src.url!, { headers, signal })
    }
    let res = await request()
    if (res.status === 416 && offset > 0) {
      // El .part no encaja con el fichero del servidor: se empieza de nuevo.
      await res.body?.cancel()
      await rm(tmpPath, { force: true })
      offset = 0
      res = await request()
    }
    const plan = res.ok
      ? resumePlan(res.status, res.headers.get('content-range'), res.headers.get('content-length'), offset)
      : null
    if (!plan || !res.body) {
      await res.body?.cancel()
      throw new Error(res.ok ? t('El servidor respondió con un rango inesperado') : `HTTP ${res.status}`)
    }
    if (!plan.append) job.validator = rangeValidator(res.headers.get('etag'), res.headers.get('last-modified'))
    job.received = plan.start
    job.total = plan.total || job.src.size || 0
    this.emit(job)

    let last = Date.now()
    let windowStart = last
    let windowBytes = 0
    const body = Readable.fromWeb(res.body as never)
    body.on('data', (chunk: Buffer) => {
      job.received += chunk.length
      windowBytes += chunk.length
      const now = Date.now()
      if (now - windowStart >= 1000) {
        const current = (windowBytes * 1000) / (now - windowStart)
        job.speed = job.speed ? job.speed * 0.6 + current * 0.4 : current
        windowStart = now
        windowBytes = 0
      }
      if (now - last > 250) {
        last = now
        this.emit(job)
      }
    })
    await pipeline(body, createWriteStream(tmpPath, { flags: plan.append ? 'a' : 'w' }), { signal })
  }

  private async finish(job: Job, finalPath: string): Promise<void> {
    const item: InstalledItem = {
      key: job.key,
      addon: job.addon,
      metaId: job.meta.id,
      name: job.meta.name,
      poster: job.meta.poster,
      background: job.meta.background,
      description: job.meta.description,
      author: job.meta.author,
      path: finalPath,
      installedAt: new Date().toISOString()
    }
    this.items = [...this.items.filter((i) => i.key !== job.key), item]
    await writeFile(this.dbPath, JSON.stringify(this.items, null, 2))
    job.state = 'done'
    job.speed = 0
    job.finishedAt = Date.now()
    job.homebrewKey = isHomebrewFile(finalPath) ? item.key : undefined
    this.emit(job)
    this.onDone(item)
  }

  /** Fuentes torrent: con su propia cola; se pausan y reanudan por piezas (ver statePath). */
  private async runTorrent(job: Job): Promise<void> {
    const src = job.src
    const folder = this.folderOf(job)
    const tmpPath = this.tmpPath(job)
    job.state = 'downloading'
    job.speed = 0
    job.peers = 0
    job.detail = undefined
    job.abort = new AbortController()
    this.emit(job)
    // Velocidad: media suavizada de lo recibido cada segundo (igual que en HTTP).
    let windowStart = Date.now()
    let windowFrom = -1
    const meter = setInterval(() => {
      const now = Date.now()
      if (windowFrom < 0) windowFrom = job.received
      const current = ((job.received - windowFrom) * 1000) / Math.max(1, now - windowStart)
      job.speed = job.speed ? job.speed * 0.6 + current * 0.4 : current
      windowStart = now
      windowFrom = job.received
      this.emit(job)
    }, 1_000)
    try {
      await mkdir(folder, { recursive: true })
      const result = await downloadTorrent({
        infoHash: src.infoHash!,
        trackers: src.trackers,
        fileIdx: src.fileIdx,
        preferredName: src.fileName,
        outputPath: tmpPath,
        statePath: this.statePath(job),
        signal: job.abort.signal,
        onProgress: (r, t) => {
          // Lo que ya estaba en disco al reanudar no cuenta para la velocidad.
          if (windowFrom < 0 || r < windowFrom) windowFrom = r
          job.received = r
          job.total = t
          this.emit(job)
        },
        onStatus: (s) => {
          job.peers = s.peers
          job.detail = torrentDetail(s) ?? undefined
          this.emit(job)
        }
      })
      const finalPath = join(folder, safeName(result.file.name || src.fileName))
      await rm(finalPath, { force: true })
      await rename(tmpPath, finalPath)
      job.detail = undefined
      job.peers = 0
      await this.finish(job, finalPath)
    } catch (err) {
      const state = job.state as DownloadState
      job.speed = 0
      job.peers = 0
      job.detail = undefined
      if (state === 'canceled') {
        await this.discard(job)
      } else if (state === 'paused') {
        // El .part y su estado se quedan para reanudar.
        this.emit(job)
      } else {
        // También se quedan: "Reintentar" sigue desde las piezas que ya hay.
        job.state = 'error'
        job.error = String(err).replace(/^Error: /, '')
        this.emit(job)
      }
    } finally {
      clearInterval(meter)
      job.abort = undefined
      await this.persist()
      this.pump()
    }
  }
}

/** Los .nro no tienen Title ID: el launcher los trata como juegos homebrew. */
export function isHomebrewFile(path: string): boolean {
  return extname(path).toLowerCase() === '.nro'
}
