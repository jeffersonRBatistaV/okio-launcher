import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createServer, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import {
  bencode,
  downloadTorrent,
  packPieces,
  parseTorrentInfo,
  pieceInsideFile,
  pieceOverlap,
  unpackPieces,
  type TorrentStatus
} from '../src/main/torrent.ts'
import { nextTorrentsToStart, torrentDetail } from '../src/main/downloads.ts'

const sha1 = (b: Buffer) => createHash('sha1').update(b).digest()

test('packPieces/unpackPieces: bitfield con el bit alto primero', () => {
  const buf = packPieces([0, 7, 8, 12], 13)
  assert.deepEqual([...buf], [0b10000001, 0b10001000])
  assert.deepEqual(unpackPieces(buf, 13), [0, 7, 8, 12])
  // Índices fuera de rango se ignoran; un bitfield corto no revienta.
  assert.deepEqual(unpackPieces(packPieces([-1, 99, 3], 10), 10), [3])
  assert.deepEqual(unpackPieces(Buffer.alloc(0), 10), [])
})

test('pieceOverlap y pieceInsideFile en un torrent de varios ficheros', () => {
  const info = {
    infoHash: '',
    name: 'pack',
    pieceLength: 100,
    pieceHashes: Array.from({ length: 4 }, () => Buffer.alloc(20)),
    totalLength: 350,
    files: [],
    single: false
  }
  // Fichero de 150 a 330: la pieza 1 (100–200) es compartida, la 2 (200–300) es suya entera.
  const file = { index: 1, name: 'juego.nsp', path: 'juego.nsp', length: 180, offset: 150 }
  assert.equal(pieceOverlap(info, file, 0), 0)
  assert.equal(pieceOverlap(info, file, 1), 50)
  assert.equal(pieceOverlap(info, file, 2), 100)
  assert.equal(pieceOverlap(info, file, 3), 30)
  assert.equal(pieceInsideFile(info, file, 1), false)
  assert.equal(pieceInsideFile(info, file, 2), true)
  assert.equal(pieceInsideFile(info, file, 3), false)
})

test('nextTorrentsToStart lleva su propia cola', () => {
  const jobs = [
    { id: 1, state: 'downloading' as const, torrent: true },
    { id: 2, state: 'downloading' as const, torrent: false },
    { id: 3, state: 'queued' as const, torrent: true },
    { id: 4, state: 'queued' as const, torrent: true },
    { id: 5, state: 'queued' as const, torrent: false }
  ]
  assert.deepEqual(nextTorrentsToStart(jobs, 2).map((j) => j.id), [3])
  assert.deepEqual(nextTorrentsToStart(jobs, 3).map((j) => j.id), [3, 4])
})

test('torrentDetail describe cada fase', () => {
  const s = (phase: TorrentStatus['phase'], checked?: number): TorrentStatus => ({ phase, peers: 0, checked })
  assert.equal(torrentDetail(s('metadata')), 'Buscando el torrent…')
  assert.equal(torrentDetail(s('checking', 0.42)), 'Comprobando lo descargado 42 %')
  assert.equal(torrentDetail(s('peers')), 'Buscando peers…')
  assert.equal(torrentDetail(s('downloading')), null)
})

/** Seeder BitTorrent mínimo: handshake, bitfield completo, unchoke y piezas despacio. */
async function fakeSeeder(data: Buffer, pieceLength: number, infoHash: Buffer, blockDelayMs: number) {
  const pieceCount = Math.ceil(data.length / pieceLength)
  const requested = new Set<number>()
  const sockets = new Set<Socket>()
  const server = createServer((sock) => {
    sockets.add(sock)
    sock.on('close', () => sockets.delete(sock))
    sock.on('error', () => {})
    let buf: Buffer = Buffer.alloc(0)
    let shook = false
    const send = (id: number, payload: Buffer = Buffer.alloc(0)) => {
      if (sock.destroyed) return
      const head = Buffer.alloc(5)
      head.writeUInt32BE(payload.length + 1, 0)
      head[4] = id
      sock.write(Buffer.concat([head, payload]))
    }
    sock.on('data', (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk])
      if (!shook) {
        if (buf.length < 68) return
        buf = buf.subarray(68)
        shook = true
        const hs = Buffer.alloc(68)
        hs[0] = 19
        Buffer.from('BitTorrent protocol').copy(hs, 1)
        infoHash.copy(hs, 28)
        Buffer.from('-TEST00-seederseeder').copy(hs, 48)
        sock.write(hs)
        send(5, packPieces(Array.from({ length: pieceCount }, (_, i) => i), pieceCount))
        send(1)
      }
      while (buf.length >= 4) {
        const len = buf.readUInt32BE(0)
        if (buf.length < 4 + len) return
        const id = len ? buf[4] : -1
        const payload = buf.subarray(5, 4 + len)
        buf = buf.subarray(4 + len)
        if (id !== 6) continue
        const index = payload.readUInt32BE(0)
        const begin = payload.readUInt32BE(4)
        const length = payload.readUInt32BE(8)
        requested.add(index)
        setTimeout(() => {
          const start = index * pieceLength + begin
          const block = data.subarray(start, start + length)
          const head = Buffer.alloc(8)
          head.writeUInt32BE(index, 0)
          head.writeUInt32BE(begin, 4)
          send(7, Buffer.concat([head, block]))
        }, blockDelayMs)
      }
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return {
    port: (server.address() as AddressInfo).port,
    requested,
    close: () => {
      for (const s of sockets) s.destroy()
      server.close()
    }
  }
}

test('torrent: pausar guarda las piezas y reanudar no las vuelve a pedir', async () => {
  const pieceLength = 32 * 1024
  const data = Buffer.alloc(10 * pieceLength + 1234)
  for (let i = 0; i < data.length; i++) data[i] = (i * 31 + 7) % 253
  const pieces: Buffer[] = []
  for (let i = 0; i < data.length; i += pieceLength) pieces.push(sha1(data.subarray(i, i + pieceLength)))
  const metadata = bencode({ length: data.length, name: 'juego.nsp', 'piece length': pieceLength, pieces: Buffer.concat(pieces) })
  const infoHash = sha1(metadata)
  const infoHashHex = infoHash.toString('hex')
  assert.ok(parseTorrentInfo(metadata, infoHashHex))

  const dir = await mkdtemp(join(tmpdir(), 'okio-torrent-'))
  const outputPath = join(dir, 'juego.nsp.part')
  const statePath = `${outputPath}.state.json`
  // Con los metadatos ya guardados no hace falta red para empezar.
  await writeFile(
    statePath,
    JSON.stringify({ v: 1, infoHash: infoHashHex, fileIdx: 0, metadata: metadata.toString('base64'), have: '' })
  )
  const seeder = await fakeSeeder(data, pieceLength, infoHash, 15)
  const peers = [{ ip: '127.0.0.1', port: seeder.port }]
  try {
    const ctrl = new AbortController()
    const statuses: TorrentStatus[] = []
    const first = downloadTorrent({
      infoHash: infoHashHex,
      outputPath,
      statePath,
      peers,
      announce: false,
      signal: ctrl.signal,
      onStatus: (s) => statuses.push(s),
      onProgress: (received) => {
        if (received >= 3 * pieceLength) ctrl.abort()
      }
    })
    await assert.rejects(first, (err: Error) => err.name === 'AbortError')
    assert.ok(statuses.some((s) => s.phase === 'downloading' && s.peers === 1) || statuses.some((s) => s.phase === 'peers'))

    const saved = JSON.parse(await readFile(statePath, 'utf8'))
    const have = unpackPieces(Buffer.from(saved.have, 'base64'), pieces.length)
    assert.ok(have.length >= 3 && have.length < pieces.length, `piezas guardadas: ${have.length}`)
    assert.ok((await stat(outputPath)).size > 0)

    seeder.requested.clear()
    let firstReported = -1
    const result = await downloadTorrent({
      infoHash: infoHashHex,
      outputPath,
      statePath,
      peers,
      announce: false,
      onProgress: (received) => {
        if (firstReported < 0) firstReported = received
      }
    })
    assert.equal(result.file.name, 'juego.nsp')
    assert.deepEqual(await readFile(outputPath), data)
    // Lo que ya estaba se cuenta desde el principio y no se pide otra vez.
    assert.ok(firstReported >= have.length * pieceLength - pieceLength)
    for (const i of have) assert.ok(!seeder.requested.has(i), `la pieza ${i} se pidió otra vez`)
    // Terminado: el estado se borra.
    await assert.rejects(stat(statePath))
  } finally {
    seeder.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('torrent: sin estado guardado comprueba el fichero por SHA-1 antes de seguir', async () => {
  const pieceLength = 16 * 1024
  const data = Buffer.alloc(6 * pieceLength)
  for (let i = 0; i < data.length; i++) data[i] = (i * 13) % 241
  const pieces: Buffer[] = []
  for (let i = 0; i < data.length; i += pieceLength) pieces.push(sha1(data.subarray(i, i + pieceLength)))
  const metadata = bencode({ length: data.length, name: 'a.nro', 'piece length': pieceLength, pieces: Buffer.concat(pieces) })
  const infoHashHex = sha1(metadata).toString('hex')
  const dir = await mkdtemp(join(tmpdir(), 'okio-torrent-'))
  const outputPath = join(dir, 'a.nro.part')
  const statePath = `${outputPath}.state.json`
  // .part con las piezas 0, 1 y 4 buenas y el resto a ceros; el estado sí guarda metadatos
  // pero de otro fichero (fileIdx distinto), así que sus piezas no valen y hay que comprobar.
  const part = Buffer.alloc(data.length)
  for (const i of [0, 1, 4]) data.copy(part, i * pieceLength, i * pieceLength, (i + 1) * pieceLength)
  await writeFile(outputPath, part)
  await writeFile(
    statePath,
    JSON.stringify({ v: 1, infoHash: infoHashHex, fileIdx: 99, metadata: metadata.toString('base64'), have: packPieces([0, 1, 2, 3, 4, 5], 6).toString('base64') })
  )
  const seeder = await fakeSeeder(data, pieceLength, sha1(metadata), 1)
  try {
    const statuses: TorrentStatus[] = []
    await downloadTorrent({
      infoHash: infoHashHex,
      outputPath,
      statePath,
      peers: [{ ip: '127.0.0.1', port: seeder.port }],
      announce: false,
      onStatus: (s) => statuses.push(s)
    })
    assert.deepEqual(await readFile(outputPath), data)
    assert.deepEqual([...seeder.requested].sort(), [2, 3, 5])
    assert.ok(statuses.some((s) => s.phase === 'checking'))
  } finally {
    seeder.close()
    await rm(dir, { recursive: true, force: true })
  }
})
