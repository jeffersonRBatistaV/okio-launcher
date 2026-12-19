import { createHash } from 'node:crypto'
import { t } from '../shared/i18n.ts'
import { createSocket } from 'node:dgram'
import { open, readFile, rm, stat, writeFile, type FileHandle } from 'node:fs/promises'
import { connect as netConnect, type Socket } from 'node:net'
import { extname } from 'node:path'
import { cleanTrackers, DEFAULT_TRACKERS, hexToBytes, normalizeInfoHash } from './magnet.ts'

/** Cliente BitTorrent mínimo (BEP 3, 10 y 9) usando solo módulos de Node. */

const BLOCK_SIZE = 16_384
const METADATA_PIECE_SIZE = 16_384
const MAX_METADATA_BYTES = 32 * 1024 * 1024
const TRACKER_TIMEOUT_MS = 8_000
const UDP_TIMEOUT_MS = 6_000
/** Sin recibir ni un byte en este tiempo, la descarga pasa a error (se puede reintentar). */
const NO_PROGRESS_TIMEOUT_MS = 180_000
const PEER_STALL_TIMEOUT_MS = 20_000
/** Cada cuánto se vuelve a preguntar a los trackers por peers nuevos. */
const REANNOUNCE_MS = 60_000
const MAX_PEERS = 30
const PROTOCOL = Buffer.from('BitTorrent protocol', 'ascii')
const GAME_EXTENSIONS = ['.nsp', '.xci', '.nsz', '.xcz', '.nro']

function sha1(data: Buffer): Buffer {
  return createHash('sha1').update(data).digest()
}

/* ---------- bencode ---------- */

export function bencode(value: unknown): Buffer {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Número no válido en bencode')
    return Buffer.from(`i${Math.trunc(value)}e`, 'ascii')
  }
  if (typeof value === 'string') {
    const b = Buffer.from(value, 'utf8')
    return Buffer.concat([Buffer.from(`${b.length}:`, 'ascii'), b])
  }
  if (Buffer.isBuffer(value)) {
    return Buffer.concat([Buffer.from(`${value.length}:`, 'ascii'), value])
  }
  if (Array.isArray(value)) {
    return Buffer.concat([Buffer.from('l', 'ascii'), ...value.map(bencode), Buffer.from('e', 'ascii')])
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [Buffer.from(k, 'utf8'), v] as const)
      .sort((a, b) => Buffer.compare(a[0], b[0]))
    return Buffer.concat([
      Buffer.from('d', 'ascii'),
      ...entries.flatMap(([k, v]) => [bencode(k), bencode(v)]),
      Buffer.from('e', 'ascii')
    ])
  }
  throw new Error('Valor no codificable en bencode')
}

export function bdecodeAt(buf: Buffer, start = 0): { value: any; next: number } {
  if (start >= buf.length) throw new Error('bencode truncado')
  const c = buf[start]
  if (c === 0x69) {
    const end = buf.indexOf(0x65, start + 1)
    if (end < 0) throw new Error('entero bencode sin cerrar')
    const n = Number(buf.toString('ascii', start + 1, end))
    if (!Number.isFinite(n)) throw new Error('entero bencode no válido')
    return { value: n, next: end + 1 }
  }
  if (c === 0x6c) {
    const list: any[] = []
    let p = start + 1
    while (p < buf.length && buf[p] !== 0x65) {
      const r = bdecodeAt(buf, p)
      list.push(r.value)
      p = r.next
    }
    if (p >= buf.length) throw new Error('lista bencode sin cerrar')
    return { value: list, next: p + 1 }
  }
  if (c === 0x64) {
    const dict: Record<string, any> = Object.create(null)
    let p = start + 1
    while (p < buf.length && buf[p] !== 0x65) {
      const k = bdecodeAt(buf, p)
      if (!Buffer.isBuffer(k.value)) throw new Error('clave bencode no válida')
      const v = bdecodeAt(buf, k.next)
      dict[k.value.toString('utf8')] = v.value
      p = v.next
    }
    if (p >= buf.length) throw new Error('diccionario bencode sin cerrar')
    return { value: dict, next: p + 1 }
  }
  if (c >= 0x30 && c <= 0x39) {
    const colon = buf.indexOf(0x3a, start)
    if (colon < 0) throw new Error('cadena bencode no válida')
    const len = Number(buf.toString('ascii', start, colon))
    if (!Number.isInteger(len) || len < 0) throw new Error('longitud bencode no válida')
    const from = colon + 1
    const to = from + len
    if (to > buf.length) throw new Error('cadena bencode truncada')
    return { value: buf.subarray(from, to), next: to }
  }
  throw new Error('bencode no válido')
}

export function bdecode(buf: Buffer): any {
  return bdecodeAt(buf, 0).value
}

/** Devuelve los bytes exactos del diccionario "info" de un .torrent (necesarios para el SHA-1). */
export function extractInfoRaw(torrent: Buffer): Buffer | null {
  try {
    if (torrent[0] !== 0x64) return null
    let p = 1
    while (p < torrent.length && torrent[p] !== 0x65) {
      const k = bdecodeAt(torrent, p)
      if (!Buffer.isBuffer(k.value)) return null
      const start = k.next
      const v = bdecodeAt(torrent, start)
      if (k.value.toString('utf8') === 'info') return torrent.subarray(start, v.next)
      p = v.next
    }
  } catch {
    // .torrent malformado
  }
  return null
}

/* ---------- Metadatos del torrent ---------- */

export interface TorrentFile {
  index: number
  name: string
  path: string
  length: number
  offset: number
}

export interface TorrentInfo {
  infoHash: string
  name: string
  pieceLength: number
  pieceHashes: Buffer[]
  totalLength: number
  files: TorrentFile[]
  single: boolean
}

function bytesToString(v: any): string | null {
  if (Buffer.isBuffer(v)) return v.toString('utf8')
  return typeof v === 'string' ? v : null
}

export function parseTorrentInfo(infoBytes: Buffer, infoHash?: string): TorrentInfo | null {
  try {
    const d = bdecode(infoBytes)
    if (!d || typeof d !== 'object' || Array.isArray(d) || Buffer.isBuffer(d)) return null
    const pieceLength = d['piece length']
    const pieces = d.pieces
    const name = bytesToString(d.name)
    if (
      !Number.isInteger(pieceLength) ||
      pieceLength <= 0 ||
      !Buffer.isBuffer(pieces) ||
      pieces.length === 0 ||
      pieces.length % 20 !== 0 ||
      !name
    ) {
      return null
    }
    const files: TorrentFile[] = []
    let totalLength = 0
    if (Array.isArray(d.files)) {
      for (const f of d.files) {
        if (!f || typeof f !== 'object' || Array.isArray(f)) continue
        const length = f.length
        if (!Number.isInteger(length) || length < 0) continue
        const parts: string[] = Array.isArray(f.path)
          ? f.path.map(bytesToString).filter((s: string | null): s is string => !!s)
          : []
        const path = parts.join('/') || name
        files.push({
          index: files.length,
          name: parts[parts.length - 1] || name,
          path,
          length,
          offset: totalLength
        })
        totalLength += length
      }
    } else {
      const length = d.length
      if (!Number.isInteger(length) || length < 0) return null
      files.push({ index: 0, name, path: name, length, offset: 0 })
      totalLength = length
    }
    if (!files.length || totalLength <= 0) return null
    const pieceHashes: Buffer[] = []
    for (let i = 0; i < pieces.length; i += 20) pieceHashes.push(Buffer.from(pieces.subarray(i, i + 20)))
    if (pieceHashes.length !== Math.ceil(totalLength / pieceLength)) return null
    return {
      infoHash: infoHash ?? sha1(infoBytes).toString('hex'),
      name,
      pieceLength,
      pieceHashes,
      totalLength,
      files,
      single: !Array.isArray(d.files)
    }
  } catch {
    return null
  }
}

/** Elige el fichero a descargar: fileIdx del addon, nombre preferido o el mayor juego conocido. */
export function chooseFile(info: TorrentInfo, fileIdx?: number, preferredName?: string): TorrentFile | null {
  if (fileIdx != null && Number.isInteger(fileIdx) && fileIdx >= 0 && fileIdx < info.files.length) {
    const exact = info.files[fileIdx]
    if (exact && exact.length > 0) return exact
  }
  const positive = info.files.filter((f) => f.length > 0)
  if (!positive.length) return null
  const want = preferredName?.replace(/\\/g, '/').split('/').pop()?.trim().toLowerCase()
  if (want) {
    const byBase = positive.find((f) => f.name.toLowerCase() === want)
    if (byBase) return byBase
    const byPath = positive.find((f) => f.path.toLowerCase() === want)
    if (byPath) return byPath
  }
  const games = positive.filter((f) => GAME_EXTENSIONS.includes(extname(f.name).toLowerCase()))
  const pool = games.length ? games : positive
  return [...pool].sort((a, b) => b.length - a.length || a.index - b.index)[0]
}

export function neededPieces(info: TorrentInfo, file: TorrentFile): number[] {
  const first = Math.floor(file.offset / info.pieceLength)
  const last = Math.floor((file.offset + file.length - 1) / info.pieceLength)
  const out: number[] = []
  for (let i = first; i <= last; i++) out.push(i)
  return out
}

/* ---------- Peers y trackers ---------- */

export interface Peer {
  ip: string
  port: number
}

export function makePeerId(): Buffer {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
  let s = '-ZT0001-'
  for (let i = 0; i < 12; i++) s += chars[Math.floor(Math.random() * chars.length)]
  return Buffer.from(s, 'ascii')
}

function percentEncode(bytes: Buffer): string {
  let out = ''
  for (const b of bytes) {
    if (
      (b >= 0x30 && b <= 0x39) ||
      (b >= 0x41 && b <= 0x5a) ||
      (b >= 0x61 && b <= 0x7a) ||
      b === 0x2d ||
      b === 0x2e ||
      b === 0x5f ||
      b === 0x7e
    ) {
      out += String.fromCharCode(b)
    } else {
      out += '%' + b.toString(16).toUpperCase().padStart(2, '0')
    }
  }
  return out
}

function parsePeers(v: any): Peer[] {
  const out: Peer[] = []
  if (Buffer.isBuffer(v) && v.length >= 6) {
    for (let i = 0; i + 6 <= v.length; i += 6) {
      const port = v.readUInt16BE(i + 4)
      if (!port) continue
      out.push({ ip: `${v[i]}.${v[i + 1]}.${v[i + 2]}.${v[i + 3]}`, port })
    }
  } else if (Array.isArray(v)) {
    for (const p of v) {
      if (!p || typeof p !== 'object') continue
      const ip = bytesToString(p.ip)?.trim()
      const port = Number(p.port)
      if (ip && Number.isInteger(port) && port > 0 && port <= 65535) out.push({ ip, port })
    }
  }
  return out
}

async function announceHttp(tracker: string, infoHash: Buffer, peerId: Buffer, left: number, port: number): Promise<Peer[]> {
  const sep = tracker.includes('?') ? '&' : '?'
  const url =
    `${tracker}${sep}info_hash=${percentEncode(infoHash)}&peer_id=${percentEncode(peerId)}` +
    `&port=${port}&uploaded=0&downloaded=0&left=${Math.max(0, Math.floor(left))}&compact=1&event=started`
  const res = await fetch(url, {
    signal: AbortSignal.timeout(TRACKER_TIMEOUT_MS),
    headers: { 'User-Agent': 'Zipert/0.1' }
  })
  if (!res.ok) return []
  const decoded = bdecode(Buffer.from(await res.arrayBuffer()))
  return decoded && typeof decoded === 'object' ? parsePeers(decoded.peers) : []
}

function announceUdp(tracker: string, infoHash: Buffer, peerId: Buffer, left: number, port: number): Promise<Peer[]> {
  return new Promise((resolve) => {
    let u: URL
    try {
      u = new URL(tracker)
    } catch {
      resolve([])
      return
    }
    const host = u.hostname.replace(/^\[|\]$/g, '')
    const trackerPort = Number(u.port || 80)
    if (!host || !Number.isInteger(trackerPort) || trackerPort <= 0 || trackerPort > 65535) {
      resolve([])
      return
    }
    const socket = createSocket('udp4')
    let settled = false
    let phase: 'connect' | 'announce' = 'connect'
    const txConnect = (Math.random() * 0xffffffff) >>> 0
    const txAnnounce = (Math.random() * 0xffffffff) >>> 0
    const finish = (peers: Peer[]) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        socket.close()
      } catch {
        // ya cerrado
      }
      resolve(peers)
    }
    const timer = setTimeout(() => finish([]), UDP_TIMEOUT_MS)
    socket.on('error', () => finish([]))
    socket.on('message', (msg) => {
      if (msg.length < 8) return
      const action = msg.readUInt32BE(0)
      const tx = msg.readUInt32BE(4)
      if (phase === 'connect') {
        if (action !== 0 || tx !== txConnect || msg.length < 16) return
        const connectionId = msg.readBigUInt64BE(8)
        phase = 'announce'
        const req = Buffer.alloc(98)
        req.writeBigUInt64BE(connectionId, 0)
        req.writeUInt32BE(1, 8)
        req.writeUInt32BE(txAnnounce, 12)
        infoHash.copy(req, 16)
        peerId.copy(req, 36)
        req.writeBigUInt64BE(0n, 56)
        req.writeBigUInt64BE(BigInt(Math.max(0, Math.floor(left))), 64)
        req.writeBigUInt64BE(0n, 72)
        req.writeUInt32BE(2, 80)
        req.writeUInt32BE(0, 84)
        req.writeUInt32BE((Math.random() * 0xffffffff) >>> 0, 88)
        req.writeInt32BE(-1, 92)
        req.writeUInt16BE(port, 96)
        socket.send(req, trackerPort, host, (err) => {
          if (err) finish([])
        })
      } else {
        if (action !== 1 || tx !== txAnnounce) return
        if (msg.length < 20) {
          finish([])
          return
        }
        finish(parsePeers(msg.subarray(20)))
      }
    })
    const req = Buffer.alloc(16)
    req.writeBigUInt64BE(0x41727101980n, 0)
    req.writeUInt32BE(0, 8)
    req.writeUInt32BE(txConnect, 12)
    socket.send(req, trackerPort, host, (err) => {
      if (err) finish([])
    })
  })
}

function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

async function gatherPeers(
  trackers: string[],
  infoHash: Buffer,
  peerId: Buffer,
  left: number,
  port = 6881
): Promise<Peer[]> {
  const list = cleanTrackers(trackers)
  const batches = await Promise.allSettled(
    list.map((t) =>
      t.toLowerCase().startsWith('udp:')
        ? announceUdp(t, infoHash, peerId, left, port)
        : announceHttp(t, infoHash, peerId, left, port)
    )
  )
  const map = new Map<string, Peer>()
  for (const b of batches) {
    if (b.status !== 'fulfilled') continue
    for (const p of b.value) {
      const key = `${p.ip}:${p.port}`
      if (!map.has(key)) map.set(key, p)
    }
  }
  return shuffle([...map.values()])
}

/* ---------- Conexión con un peer ---------- */

interface PeerMessage {
  id: number
  payload: Buffer
}

type PeerOutcome = PeerMessage | 'closed' | 'timeout'

function encodeHandshake(infoHash: Buffer, peerId: Buffer): Buffer {
  const b = Buffer.alloc(68)
  b[0] = 19
  PROTOCOL.copy(b, 1)
  b[25] |= 0x10 // extensión BEP 10
  infoHash.copy(b, 28)
  peerId.copy(b, 48)
  return b
}

class PeerConn {
  private inbuf: Buffer = Buffer.alloc(0)
  private handshakeDone = false
  private queue: PeerMessage[] = []
  private waiter: ((v: PeerOutcome) => void) | null = null
  private closed = false
  private handshakeResolve!: (ok: boolean) => void
  private socket: Socket
  private infoHash: Buffer
  readonly handshake: Promise<boolean>

  constructor(socket: Socket, infoHash: Buffer) {
    this.socket = socket
    this.infoHash = infoHash
    this.handshake = new Promise((resolve) => {
      this.handshakeResolve = resolve
    })
    socket.on('data', (chunk: Buffer) => this.onData(chunk))
    socket.on('error', () => this.close())
    socket.on('close', () => this.close())
  }

  private close(): void {
    if (this.closed) return
    this.closed = true
    this.handshakeResolve(false)
    if (this.waiter) {
      const w = this.waiter
      this.waiter = null
      w('closed')
    }
  }

  destroy(): void {
    // close() despierta a quien espere en next(); si no, se quedaría hasta su timeout.
    this.close()
    try {
      this.socket.destroy()
    } catch {
      // ya cerrado
    }
  }

  private deliver(msg: PeerMessage): void {
    if (this.waiter) {
      const w = this.waiter
      this.waiter = null
      w(msg)
    } else {
      this.queue.push(msg)
    }
  }

  private onData(chunk: Buffer): void {
    if (this.closed) return
    this.inbuf = this.inbuf.length ? Buffer.concat([this.inbuf, chunk]) : chunk
    if (!this.handshakeDone) {
      if (this.inbuf.length < 68) return
      const h = this.inbuf.subarray(0, 68)
      this.inbuf = this.inbuf.subarray(68)
      const ok =
        h[0] === 19 &&
        h.toString('latin1', 1, 20) === 'BitTorrent protocol' &&
        h.subarray(28, 48).equals(this.infoHash)
      this.handshakeDone = true
      this.handshakeResolve(ok)
      if (!ok) {
        this.destroy()
        return
      }
    }
    while (this.inbuf.length >= 4) {
      const len = this.inbuf.readUInt32BE(0)
      if (len === 0) {
        this.inbuf = this.inbuf.subarray(4)
        continue
      }
      if (len > 2 * 1024 * 1024) {
        this.destroy()
        return
      }
      if (this.inbuf.length < 4 + len) return
      const id = this.inbuf[4]
      const payload = Buffer.from(this.inbuf.subarray(5, 4 + len))
      this.inbuf = this.inbuf.subarray(4 + len)
      this.deliver({ id, payload })
    }
  }

  next(timeoutMs: number): Promise<PeerOutcome> {
    if (this.queue.length) return Promise.resolve(this.queue.shift()!)
    if (this.closed) return Promise.resolve('closed')
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | null = null
      const done = (v: PeerOutcome) => {
        if (timer) clearTimeout(timer)
        if (this.waiter === done) this.waiter = null
        resolve(v)
      }
      this.waiter = done
      if (timeoutMs > 0) timer = setTimeout(() => done('timeout'), timeoutMs)
    })
  }

  send(id: number, payload: Buffer = Buffer.alloc(0)): void {
    if (this.closed) return
    const len = payload.length + 1
    const buf = Buffer.alloc(4 + len)
    buf.writeUInt32BE(len, 0)
    buf[4] = id
    payload.copy(buf, 5)
    try {
      this.socket.write(buf)
    } catch {
      this.close()
    }
  }

  sendExtended(extId: number, payload: Buffer): void {
    this.send(20, Buffer.concat([Buffer.from([extId]), payload]))
  }
}

async function openPeer(peer: Peer, infoHash: Buffer, peerId: Buffer, timeoutMs = 7_000): Promise<PeerConn> {
  const socket = netConnect({ host: peer.ip, port: peer.port })
  socket.setNoDelay(true)
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.destroy()
      reject(new Error('timeout'))
    }, timeoutMs)
    const onConnect = () => {
      clearTimeout(timer)
      socket.removeListener('error', onError)
      resolve()
    }
    const onError = (err: Error) => {
      clearTimeout(timer)
      reject(err)
    }
    socket.once('connect', onConnect)
    socket.once('error', onError)
  })
  const conn = new PeerConn(socket, infoHash)
  socket.write(encodeHandshake(infoHash, peerId))
  let hsTimer: ReturnType<typeof setTimeout> | null = null
  const ok = await Promise.race([
    conn.handshake,
    new Promise<boolean>((resolve) => {
      hsTimer = setTimeout(() => resolve(false), timeoutMs)
    })
  ])
  if (hsTimer) clearTimeout(hsTimer)
  if (!ok) {
    conn.destroy()
    throw new Error('handshake fallido')
  }
  conn.sendExtended(0, bencode({ m: { ut_metadata: 1 }, v: 'Zipert 0.1' }))
  return conn
}

/* ---------- Metadatos por BEP 9 (ut_metadata) ---------- */

const OUR_UT_METADATA_ID = 1

async function metadataFromConn(conn: PeerConn, budgetMs: number, infoHashHex: string): Promise<Buffer | null> {
  const start = Date.now()
  let remoteId: number | null = null
  let size: number | null = null
  while (Date.now() - start < Math.min(budgetMs, 15_000)) {
    const r = await conn.next(Math.max(1, Math.min(budgetMs, 15_000) - (Date.now() - start)))
    if (r === 'closed' || r === 'timeout') return null
    if (r.id === 20 && r.payload.length > 1 && r.payload[0] === 0) {
      try {
        const hs = bdecode(r.payload.subarray(1))
        const ut = hs?.m && typeof hs.m === 'object' && !Buffer.isBuffer(hs.m) ? hs.m.ut_metadata : null
        const hsSize = hs?.metadata_size
        if (typeof ut === 'number' && ut > 0 && ut < 256) remoteId = ut
        if (typeof hsSize === 'number' && hsSize > 0) size = hsSize
        if (remoteId && size) break
      } catch {
        // handshake extendido no válido
      }
    }
  }
  if (!remoteId || !size || size > MAX_METADATA_BYTES) return null
  const totalPieces = Math.ceil(size / METADATA_PIECE_SIZE)
  const parts = new Map<number, Buffer>()
  for (let i = 0; i < totalPieces; i++) conn.sendExtended(remoteId, bencode({ msg_type: 0, piece: i }))
  const deadline = Date.now() + Math.min(budgetMs, 25_000)
  while (parts.size < totalPieces && Date.now() < deadline) {
    const r = await conn.next(Math.max(1, deadline - Date.now()))
    if (r === 'closed' || r === 'timeout') return null
    if (r.id !== 20 || r.payload.length < 2 || r.payload[0] !== OUR_UT_METADATA_ID) continue
    try {
      const header = bdecodeAt(r.payload, 1)
      const dict = header.value
      const data = r.payload.subarray(header.next)
      if (!dict || typeof dict !== 'object' || Array.isArray(dict)) continue
      if (dict.msg_type === 2) return null
      if (dict.msg_type !== 1 || typeof dict.piece !== 'number' || typeof dict.total_size !== 'number') continue
      if (!Number.isInteger(dict.piece) || dict.piece < 0 || dict.piece >= totalPieces) continue
      const expectedLen = Math.min(METADATA_PIECE_SIZE, size - dict.piece * METADATA_PIECE_SIZE)
      if (data.length !== expectedLen) continue
      if (!parts.has(dict.piece)) parts.set(dict.piece, Buffer.from(data))
    } catch {
      // mensaje extendido no válido
    }
  }
  if (parts.size !== totalPieces) return null
  const metadata = Buffer.concat(Array.from({ length: totalPieces }, (_, i) => parts.get(i)!))
  return metadata.length === size && sha1(metadata).toString('hex') === infoHashHex ? metadata : null
}

async function fetchCachedTorrent(infoHash: string): Promise<Buffer | null> {
  try {
    const res = await fetch(`https://itorrents.org/torrent/${infoHash}.torrent`, {
      signal: AbortSignal.timeout(4_000),
      headers: { 'User-Agent': 'Zipert/0.1' }
    })
    if (!res.ok) return null
    const buf = Buffer.from(await res.arrayBuffer())
    const info = extractInfoRaw(buf)
    if (!info || sha1(info).toString('hex') !== infoHash) return null
    return info
  } catch {
    return null
  }
}

async function fetchMetadataFromPeers(
  peers: Peer[],
  infoHash: Buffer,
  peerId: Buffer,
  timeoutMs: number
): Promise<Buffer | null> {
  const queue = [...peers]
  const active = new Set<PeerConn>()
  let found: Buffer | null = null
  const deadline = Date.now() + timeoutMs
  const worker = async () => {
    while (!found && Date.now() < deadline) {
      const peer = queue.shift()
      if (!peer) return
      let conn: PeerConn | null = null
      try {
        conn = await openPeer(peer, infoHash, peerId, Math.min(7_000, Math.max(1_000, deadline - Date.now())))
        if (found) return
        active.add(conn)
        const meta = await metadataFromConn(conn, Math.max(1_000, deadline - Date.now()), infoHash.toString('hex'))
        if (meta && !found) {
          found = meta
          for (const c of active) c.destroy()
        }
      } catch {
        // peer caído o incompatible
      } finally {
        if (conn) {
          active.delete(conn)
          conn.destroy()
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(8, Math.max(1, queue.length)) }, worker))
  return found
}

async function fetchMetadata(infoHashHex: string, trackers: string[], peerId: Buffer, left: number): Promise<Buffer> {
  const infoHash = hexToBytes(infoHashHex)
  const cachePromise = fetchCachedTorrent(infoHashHex)
  const peers = await gatherPeers(trackers, infoHash, peerId, left)
  let cached: Buffer | null = null
  try {
    cached = await cachePromise
  } catch {
    cached = null
  }
  if (cached) return cached
  if (!peers.length) throw new Error(t('No se encontraron peers para el torrent'))
  const meta = await fetchMetadataFromPeers(peers, infoHash, peerId, 30_000)
  if (!meta) throw new Error(t('No se pudieron obtener los metadatos del torrent'))
  return meta
}

/* ---------- Descarga de piezas ---------- */

class PieceScheduler {
  private state: Uint8Array
  private neededSet: Set<number>
  private remaining: number

  constructor(pieceCount: number, needed: number[]) {
    this.state = new Uint8Array(pieceCount)
    this.neededSet = new Set(needed)
    this.remaining = this.neededSet.size
  }

  get done(): boolean {
    return this.remaining === 0
  }

  isNeeded(i: number): boolean {
    return this.neededSet.has(i)
  }

  isDone(i: number): boolean {
    return this.state[i] === 2
  }

  claim(has: (i: number) => boolean): number | null {
    for (const i of this.neededSet) {
      if (this.state[i] === 0 && has(i)) {
        this.state[i] = 1
        return i
      }
    }
    return null
  }

  release(i: number): void {
    if (this.state[i] === 1) this.state[i] = 0
  }

  complete(i: number): void {
    if (this.state[i] !== 2) {
      this.state[i] = 2
      this.remaining--
    }
  }
}

/** Fase de un torrent en marcha, para mostrarla en la interfaz. */
export type TorrentPhase = 'metadata' | 'checking' | 'peers' | 'downloading'

export interface TorrentStatus {
  phase: TorrentPhase
  /** Peers conectados ahora mismo. */
  peers: number
  /** En 'checking': parte del fichero ya comprobada (0–1). */
  checked?: number
}

export interface TorrentDownloadOptions {
  infoHash: string
  trackers?: string[]
  fileIdx?: number
  preferredName?: string
  outputPath: string
  onProgress?: (received: number, total: number) => void
  onStatus?: (s: TorrentStatus) => void
  /** Al abortar se para enseguida y se guarda lo descargado para reanudar. */
  signal?: AbortSignal
  /** Fichero con los metadatos y las piezas ya escritas; permite reanudar sin volver a empezar. */
  statePath?: string
  /** Peers conocidos de antemano (x.pe de un magnet). */
  peers?: Peer[]
  /** false: no preguntar a los trackers, solo usar `peers`. */
  announce?: boolean
}

export interface TorrentDownloadResult {
  path: string
  info: TorrentInfo
  file: TorrentFile
}

/** Lo que se guarda en statePath. */
interface ResumeState {
  v: 1
  infoHash: string
  fileIdx: number
  /** Diccionario info en base64: al reanudar no hay que volver a pedirlo a los peers. */
  metadata: string
  /** Bitfield (BEP 3) de las piezas ya escritas, en base64. */
  have: string
}

/** Bitfield con el bit alto primero, como el mensaje "bitfield" de BEP 3. */
export function packPieces(indices: Iterable<number>, count: number): Buffer {
  const buf = Buffer.alloc(Math.ceil(count / 8))
  for (const i of indices) if (Number.isInteger(i) && i >= 0 && i < count) buf[i >> 3] |= 0x80 >> (i & 7)
  return buf
}

export function unpackPieces(buf: Buffer, count: number): number[] {
  const out: number[] = []
  for (let i = 0; i < count && i >> 3 < buf.length; i++) if (buf[i >> 3] & (0x80 >> (i & 7))) out.push(i)
  return out
}

/** Bytes del fichero elegido que caen dentro de una pieza. */
export function pieceOverlap(info: TorrentInfo, file: TorrentFile, idx: number): number {
  const start = idx * info.pieceLength
  const end = Math.min(start + info.pieceLength, info.totalLength)
  return Math.max(0, Math.min(end, file.offset + file.length) - Math.max(start, file.offset))
}

/** La pieza cae entera en el fichero: se puede comprobar su SHA-1 leyendo solo ese fichero. */
export function pieceInsideFile(info: TorrentInfo, file: TorrentFile, idx: number): boolean {
  const start = idx * info.pieceLength
  const end = Math.min(start + info.pieceLength, info.totalLength)
  return start >= file.offset && end <= file.offset + file.length
}

function abortError(): Error {
  const err = new Error('Descarga detenida')
  err.name = 'AbortError'
  return err
}

/** Espera a la promesa, pero se rinde en cuanto se aborta (la promesa sigue sola y se ignora). */
function untilAborted<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return p
  if (signal.aborted) return Promise.reject(abortError())
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError())
    signal.addEventListener('abort', onAbort, { once: true })
    p.then(
      (v) => {
        signal.removeEventListener('abort', onAbort)
        resolve(v)
      },
      (e) => {
        signal.removeEventListener('abort', onAbort)
        reject(e)
      }
    )
  })
}

async function readResumeState(path: string | undefined, infoHashHex: string): Promise<ResumeState | null> {
  if (!path) return null
  try {
    const s = JSON.parse(await readFile(path, 'utf8'))
    if (s?.v === 1 && s.infoHash === infoHashHex && typeof s.metadata === 'string' && typeof s.have === 'string') return s
  } catch {
    // Sin estado guardado o roto: se empieza comprobando el fichero.
  }
  return null
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function downloadTorrent(opts: TorrentDownloadOptions): Promise<TorrentDownloadResult> {
  const signal = opts.signal
  const infoHashHex = normalizeInfoHash(opts.infoHash)
  if (!infoHashHex) throw new Error(t('Info hash de torrent no válido'))
  if (signal?.aborted) throw abortError()
  const infoHash = hexToBytes(infoHashHex)
  const trackers = cleanTrackers([...(opts.trackers ?? []), ...DEFAULT_TRACKERS])
  const peerId = makePeerId()
  const conns = new Set<PeerConn>()
  const status = (phase: TorrentPhase, checked?: number) => opts.onStatus?.({ phase, peers: conns.size, checked })

  const saved = await readResumeState(opts.statePath, infoHashHex)
  let cachedMeta: Buffer | null = saved ? Buffer.from(saved.metadata, 'base64') : null
  if (cachedMeta && sha1(cachedMeta).toString('hex') !== infoHashHex) cachedMeta = null
  if (!cachedMeta) status('metadata')
  const meta: Buffer = cachedMeta ?? (await untilAborted(fetchMetadata(infoHashHex, trackers, peerId, 1), signal))
  const info = parseTorrentInfo(meta, infoHashHex)
  if (!info || info.infoHash !== infoHashHex) throw new Error(t('Metadatos del torrent no válidos'))
  const file = chooseFile(info, opts.fileIdx, opts.preferredName)
  if (!file) throw new Error(t('El torrent no contiene ficheros descargables'))

  const needed = neededPieces(info, file)
  const scheduler = new PieceScheduler(info.pieceHashes.length, needed)
  const existing = await stat(opts.outputPath).catch(() => null)
  const fh: FileHandle = await open(opts.outputPath, existing ? 'r+' : 'w')
  const fileStart = file.offset
  const fileEnd = file.offset + file.length
  let received = 0
  let lastEmit = 0
  let lastProgress = Date.now()
  let aborted: Error | null = null
  /** Escrituras en curso: al parar hay que esperarlas antes de cerrar el fichero. */
  const writing = new Set<Promise<unknown>>()

  const emit = (force = false) => {
    if (force || Date.now() - lastEmit > 250) {
      lastEmit = Date.now()
      opts.onProgress?.(received, file.length)
    }
  }

  let saving: Promise<void> = Promise.resolve()
  let saveTimer: ReturnType<typeof setTimeout> | null = null
  const saveState = (): Promise<void> => {
    if (!opts.statePath) return saving
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    const state: ResumeState = {
      v: 1,
      infoHash: infoHashHex,
      fileIdx: file.index,
      metadata: meta.toString('base64'),
      have: packPieces(needed.filter((i) => scheduler.isDone(i)), info.pieceHashes.length).toString('base64')
    }
    const path = opts.statePath
    saving = saving.then(() => writeFile(path, JSON.stringify(state))).catch(() => {})
    return saving
  }
  const scheduleSave = () => {
    if (!saveTimer && opts.statePath) saveTimer = setTimeout(() => void saveState(), 2_000)
  }

  const writePiece = async (idx: number, data: Buffer): Promise<boolean> => {
    if (aborted) return false
    if (!sha1(data).equals(info.pieceHashes[idx])) {
      scheduler.release(idx)
      return false
    }
    const pieceStart = idx * info.pieceLength
    const pieceEnd = pieceStart + data.length
    const from = Math.max(pieceStart, fileStart)
    const to = Math.min(pieceEnd, fileEnd)
    if (to > from) {
      const w = fh.write(data, from - pieceStart, to - from, from - fileStart)
      writing.add(w)
      try {
        await w
      } finally {
        writing.delete(w)
      }
      received += to - from
      lastProgress = Date.now()
      emit(true)
    }
    scheduler.complete(idx)
    scheduleSave()
    for (const c of conns) c.send(4, (() => { const b = Buffer.alloc(4); b.writeUInt32BE(idx, 0); return b })())
    // Terminado: se sueltan los peers para no esperar a que caduquen.
    if (scheduler.done) for (const c of conns) c.destroy()
    return true
  }

  const runPeer = async (peer: Peer): Promise<void> => {
    let conn: PeerConn
    try {
      conn = await openPeer(peer, infoHash, peerId)
    } catch {
      return
    }
    conns.add(conn)
    try {
      conn.send(2) // interested
      const have = new Set<number>()
      let choked = true
      let pieceIdx: number | null = null
      let pieceBuf: Buffer | null = null
      let blocksTotal = 0
      let blocksGot: Uint8Array | null = null
      let gotCount = 0
      let nextReq = 0
      let outstanding = 0
      let lastPeerMessage = Date.now()
      const PIPELINE = 32

      const clearCurrent = () => {
        if (pieceIdx != null) scheduler.release(pieceIdx)
        pieceIdx = null
        pieceBuf = null
        blocksGot = null
        blocksTotal = 0
        gotCount = 0
        nextReq = 0
        outstanding = 0
      }

      while (!scheduler.done && !aborted) {
        if (!choked) {
          if (pieceIdx == null) {
            const idx = scheduler.claim((i) => have.has(i))
            if (idx != null) {
              pieceIdx = idx
              const pieceStart = idx * info.pieceLength
              const pieceLen = Math.min(info.pieceLength, info.totalLength - pieceStart)
              pieceBuf = Buffer.allocUnsafe(pieceLen)
              blocksTotal = Math.ceil(pieceLen / BLOCK_SIZE)
              blocksGot = new Uint8Array(blocksTotal)
              gotCount = 0
              nextReq = 0
              outstanding = 0
            }
          }
          if (pieceIdx != null && pieceBuf) {
            const pieceLen = pieceBuf.length
            while (outstanding < PIPELINE && nextReq < blocksTotal) {
              const begin = nextReq * BLOCK_SIZE
              const len = Math.min(BLOCK_SIZE, pieceLen - begin)
              const req = Buffer.alloc(12)
              req.writeUInt32BE(pieceIdx, 0)
              req.writeUInt32BE(begin, 4)
              req.writeUInt32BE(len, 8)
              conn.send(6, req)
              nextReq++
              outstanding++
            }
          }
        }
        const r = await conn.next(pieceIdx != null ? 500 : 1000)
        if (r === 'closed') break
        if (r === 'timeout') {
          if (Date.now() - lastPeerMessage > PEER_STALL_TIMEOUT_MS) break
          continue
        }
        lastPeerMessage = Date.now()
        if (r.id === 0) {
          choked = true
          clearCurrent()
        } else if (r.id === 1) {
          choked = false
        } else if (r.id === 4 && r.payload.length >= 4) {
          const idx = r.payload.readUInt32BE(0)
          if (scheduler.isNeeded(idx)) have.add(idx)
        } else if (r.id === 5) {
          for (let byte = 0; byte < r.payload.length; byte++) {
            const b = r.payload[byte]
            if (!b) continue
            for (let bit = 0; bit < 8; bit++) {
              if (b & (0x80 >> bit)) {
                const idx = byte * 8 + bit
                if (idx < info.pieceHashes.length && scheduler.isNeeded(idx)) have.add(idx)
              }
            }
          }
        } else if (r.id === 7 && r.payload.length >= 8 && pieceIdx != null && pieceBuf && blocksGot) {
          const idx = r.payload.readUInt32BE(0)
          const begin = r.payload.readUInt32BE(4)
          if (idx !== pieceIdx || begin % BLOCK_SIZE !== 0) continue
          const blockIdx = begin / BLOCK_SIZE
          if (blockIdx < 0 || blockIdx >= blocksTotal) continue
          const data = r.payload.subarray(8)
          const expectLen = Math.min(BLOCK_SIZE, pieceBuf.length - begin)
          if (data.length !== expectLen) continue
          outstanding = Math.max(0, outstanding - 1)
          if (blocksGot[blockIdx]) continue
          blocksGot[blockIdx] = 1
          gotCount++
          data.copy(pieceBuf, begin)
          if (gotCount === blocksTotal) {
            await writePiece(pieceIdx, pieceBuf)
            clearCurrent()
          }
        }
      }
      clearCurrent()
    } finally {
      conns.delete(conn)
      conn.destroy()
    }
  }

  /** Para la descarga: cierra los peers y despierta al bucle principal. */
  let wake: () => void = () => {}
  const stopped = new Promise<void>((resolve) => (wake = resolve))
  const stop = (err: Error) => {
    if (aborted) return
    aborted = err
    for (const c of conns) c.destroy()
    wake()
  }
  const onAbort = () => stop(abortError())
  signal?.addEventListener('abort', onAbort, { once: true })
  let watchdog: ReturnType<typeof setInterval> | null = null

  try {
    if (existing && existing.size > file.length) await fh.truncate(file.length)

    // Reanudar: las piezas del estado guardado se dan por buenas; sin estado, se comprueba el fichero.
    if (existing) {
      const trusted =
        saved && saved.fileIdx === file.index
          ? new Set(unpackPieces(Buffer.from(saved.have, 'base64'), info.pieceHashes.length))
          : null
      if (trusted) {
        for (const i of needed) {
          if (!trusted.has(i)) continue
          scheduler.complete(i)
          received += pieceOverlap(info, file, i)
        }
      } else if (existing.size > 0) {
        let lastCheck = 0
        for (let n = 0; n < needed.length; n++) {
          if (aborted) throw aborted
          const i = needed[n]
          if (Date.now() - lastCheck > 250) {
            lastCheck = Date.now()
            status('checking', n / needed.length)
          }
          // Las piezas que comparten bytes con otros ficheros no se pueden comprobar: se bajan otra vez.
          if (!pieceInsideFile(info, file, i)) continue
          const start = i * info.pieceLength
          const len = Math.min(info.pieceLength, info.totalLength - start)
          if (start - fileStart + len > existing.size) continue
          const buf = Buffer.allocUnsafe(len)
          const { bytesRead } = await fh.read(buf, 0, len, start - fileStart)
          if (bytesRead === len && sha1(buf).equals(info.pieceHashes[i])) {
            scheduler.complete(i)
            received += len
          }
        }
      }
    }
    emit(true)
    await saveState()

    if (!scheduler.done) {
      if (aborted) throw aborted
      /** Último intento con cada peer, para no repetirlos enseguida. */
      const tried = new Map<string, number>()
      const queue: Peer[] = [...(opts.peers ?? [])]
      const useTrackers = opts.announce !== false
      let lastAnnounce = 0
      let announcing: Promise<void> | null = null
      const announce = (): Promise<void> => {
        if (!useTrackers) return Promise.resolve()
        if (announcing) return announcing
        lastAnnounce = Date.now()
        announcing = gatherPeers(trackers, infoHash, peerId, file.length - received)
          .then((peers) => {
            const now = Date.now()
            for (const p of peers) {
              const key = `${p.ip}:${p.port}`
              const last = tried.get(key)
              if (last != null && now - last < REANNOUNCE_MS) continue
              if (queue.some((q) => q.ip === p.ip && q.port === p.port)) continue
              queue.push(p)
            }
          })
          .catch(() => {})
          .finally(() => {
            announcing = null
          })
        return announcing
      }

      status('peers')
      // Con peers conocidos se empieza ya; los trackers contestan en segundo plano.
      if (queue.length) void announce()
      else await untilAborted(announce(), signal)
      lastProgress = Date.now()
      watchdog = setInterval(() => {
        const now = Date.now()
        if (now - lastProgress > NO_PROGRESS_TIMEOUT_MS) {
          stop(
            new Error(
              conns.size ? t('El torrent se ha quedado sin progreso') : t('No hay peers disponibles para este torrent ahora mismo')
            )
          )
          return
        }
        // Más peers: cada minuto, o antes si se han acabado los conocidos.
        if (now - lastAnnounce > REANNOUNCE_MS || (!queue.length && conns.size < 5 && now - lastAnnounce > 10_000)) {
          void announce()
        }
        status(conns.size ? 'downloading' : 'peers')
      }, 1_000)

      const workers = Array.from({ length: MAX_PEERS }, async () => {
        while (!scheduler.done && !aborted) {
          const peer = queue.shift()
          if (!peer) {
            await sleep(1_000)
            continue
          }
          tried.set(`${peer.ip}:${peer.port}`, Date.now())
          try {
            await runPeer(peer)
          } catch {
            // Un peer que falla no debe tumbar la descarga.
          }
        }
      })
      // Al parar no se espera a las conexiones que aún se están abriendo.
      await Promise.race([Promise.all(workers), stopped])
      if (aborted) throw aborted
      if (!scheduler.done) throw new Error(t('No se pudieron descargar todas las piezas del torrent'))
    }

    await Promise.allSettled([...writing])
    await fh.sync().catch(() => {})
    if (saveTimer) clearTimeout(saveTimer)
    await saving
    if (opts.statePath) await rm(opts.statePath, { force: true })
    emit(true)
    return { path: opts.outputPath, info, file }
  } catch (err) {
    if (!aborted) aborted = err instanceof Error ? err : new Error(String(err))
    for (const c of conns) c.destroy()
    // Lo descargado se queda (pausa o error): "Reanudar"/"Reintentar" sigue desde aquí.
    await Promise.allSettled([...writing])
    await saveState()
    throw err
  } finally {
    if (watchdog) clearInterval(watchdog)
    if (saveTimer) clearTimeout(saveTimer)
    signal?.removeEventListener('abort', onAbort)
    await fh.close().catch(() => {})
  }
}
