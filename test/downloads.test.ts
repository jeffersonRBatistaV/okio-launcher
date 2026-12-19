import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { DownloadProgress } from '../src/shared/types.ts'
import { Downloads, nextToStart, rangeValidator, resumePlan } from '../src/main/downloads.ts'

test('resumePlan: 200 empieza de cero, 206 con el rango pedido añade', () => {
  assert.deepEqual(resumePlan(200, null, '1000', 0), { append: false, start: 0, total: 1000 })
  // El servidor ignora el Range: se vuelve a empezar.
  assert.deepEqual(resumePlan(200, null, '1000', 400), { append: false, start: 0, total: 1000 })
  assert.deepEqual(resumePlan(206, 'bytes 400-999/1000', '600', 400), { append: true, start: 400, total: 1000 })
  assert.deepEqual(resumePlan(206, 'bytes 400-999/*', '600', 400), { append: true, start: 400, total: 0 })
  assert.equal(resumePlan(206, 'bytes 0-599/1000', '600', 400), null)
  assert.equal(resumePlan(206, null, '600', 400), null)
  assert.equal(resumePlan(404, null, null, 0), null)
})

test('rangeValidator descarta ETag débiles', () => {
  assert.equal(rangeValidator('"abc"', 'x'), '"abc"')
  assert.equal(rangeValidator('W/"abc"', 'Tue, 01 Dec 2026 00:00:00 GMT'), 'Tue, 01 Dec 2026 00:00:00 GMT')
  assert.equal(rangeValidator(null, null), undefined)
})

test('nextToStart respeta el máximo y no cuenta los torrents', () => {
  const jobs = [
    { id: 1, state: 'downloading' as const, torrent: false },
    { id: 2, state: 'downloading' as const, torrent: true },
    { id: 3, state: 'queued' as const, torrent: false },
    { id: 4, state: 'paused' as const, torrent: false },
    { id: 5, state: 'queued' as const, torrent: false }
  ]
  assert.deepEqual(nextToStart(jobs, 2).map((j) => j.id), [3])
  assert.deepEqual(nextToStart(jobs, 1).map((j) => j.id), [])
  assert.deepEqual(nextToStart(jobs, 4).map((j) => j.id), [3, 5])
})

/** Servidor local que sirve un fichero despacio y acepta Range. */
async function slowServer(data: Buffer) {
  const ranges: string[] = []
  const server = createServer((req, res) => {
    const range = req.headers.range
    ranges.push(range ?? '')
    let start = 0
    if (range) {
      start = Number(/bytes=(\d+)-/.exec(range)![1])
      res.writeHead(206, {
        'content-range': `bytes ${start}-${data.length - 1}/${data.length}`,
        'content-length': data.length - start,
        etag: '"v1"'
      })
    } else {
      res.writeHead(200, { 'content-length': data.length, etag: '"v1"' })
    }
    let pos = start
    const tick = setInterval(() => {
      if (res.destroyed) return clearInterval(tick)
      const next = Math.min(pos + 4096, data.length)
      res.write(data.subarray(pos, next))
      pos = next
      if (pos >= data.length) {
        clearInterval(tick)
        res.end()
      }
    }, 5)
    res.on('close', () => clearInterval(tick))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as AddressInfo).port
  return { url: `http://localhost:${port}/juego.nro`, ranges, close: () => server.close() }
}

function waitFor(events: DownloadProgress[], pred: (p: DownloadProgress) => boolean, ms = 10_000) {
  return new Promise<DownloadProgress>((resolve, reject) => {
    const t0 = Date.now()
    const check = () => {
      const hit = events.find(pred)
      if (hit) return resolve(hit)
      if (Date.now() - t0 > ms) return reject(new Error('tiempo agotado'))
      setTimeout(check, 10)
    }
    check()
  })
}

async function waitQueue(dir: string, state: string) {
  for (let i = 0; i < 200; i++) {
    const saved = await readFile(join(dir, 'okio-queue.json'), 'utf8').catch(() => '')
    if (saved.includes(`"state": "${state}"`)) return
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error('la cola no se guardó')
}

test('pausar y reanudar sigue desde el .part con Range', async () => {
  const data = Buffer.alloc(256 * 1024)
  for (let i = 0; i < data.length; i++) data[i] = (i * 7) % 251
  const srv = await slowServer(data)
  const dir = await mkdtemp(join(tmpdir(), 'okio-dl-'))
  try {
    const dl = new Downloads(dir)
    await dl.load()
    const events: DownloadProgress[] = []
    dl.onProgress = (p) => events.push(p)
    const meta = { id: 'hb1', name: 'Juego Homebrew' }
    const key = await dl.enqueue('builtin:test', meta, { name: 'x', url: srv.url, fileName: 'juego.nro' })

    await waitFor(events, (p) => p.state === 'downloading' && p.received > 32 * 1024)
    dl.pause(key)
    await waitFor(events, (p) => p.state === 'paused')
    await waitQueue(dir, 'paused')
    const partial = (await stat(join(dir, 'Juego Homebrew', '.juego.nro.part'))).size
    assert.ok(partial > 0 && partial < data.length)

    // La cola se guarda en disco y otra instancia la recupera.
    const again = new Downloads(dir)
    await again.load()
    assert.equal(again.queue()[0]?.state, 'paused')

    dl.resume(key)
    const done = await waitFor(events, (p) => p.state === 'done')
    assert.equal(done.homebrewKey, key)
    assert.deepEqual(await readFile(join(dir, 'Juego Homebrew', 'juego.nro')), data)
    assert.equal(srv.ranges[0], '')
    assert.equal(srv.ranges[1], `bytes=${partial}-`)
    assert.equal(dl.find('builtin:test', 'hb1')?.name, 'Juego Homebrew')
  } finally {
    srv.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('forget quita el elemento y su descarga terminada, pero no una activa', async () => {
  const data = Buffer.alloc(256 * 1024, 2)
  const srv = await slowServer(data)
  const dir = await mkdtemp(join(tmpdir(), 'okio-dl-'))
  try {
    const dl = new Downloads(dir)
    await dl.load()
    const events: DownloadProgress[] = []
    dl.onProgress = (p) => events.push(p)
    await dl.enqueue('builtin:test', { id: 'hb3', name: 'Hecho' }, { name: 'x', url: srv.url, fileName: 'hecho.nro' })
    await waitFor(events, (p) => p.state === 'done')
    const item = dl.find('builtin:test', 'hb3')!
    assert.equal(dl.queue().length, 1)

    const active = await dl.enqueue('builtin:test', { id: 'hb4', name: 'Activo' }, { name: 'x', url: srv.url, fileName: 'activo.nro' })
    await waitFor(events, (p) => p.state === 'downloading' && p.received > 0)
    events.length = 0
    await dl.forget([item.path])
    assert.equal(dl.find('builtin:test', 'hb3'), undefined)
    assert.ok(events.some((p) => p.key === item.key && p.state === 'removed'))
    assert.equal(dl.queue().length, 1)
    assert.equal(dl.queue()[0]?.key, active)
    const reloaded = new Downloads(dir)
    await reloaded.load()
    assert.equal(reloaded.find('builtin:test', 'hb3'), undefined)

    await dl.cancel(active)
    events.length = 0
    await dl.forget([join(dir, 'no existe')])
    assert.equal(events.length, 0)
  } finally {
    srv.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('cancelar borra el .part y quita la descarga', async () => {
  const data = Buffer.alloc(256 * 1024, 1)
  const srv = await slowServer(data)
  const dir = await mkdtemp(join(tmpdir(), 'okio-dl-'))
  try {
    const dl = new Downloads(dir)
    await dl.load()
    const events: DownloadProgress[] = []
    dl.onProgress = (p) => events.push(p)
    const key = await dl.enqueue('builtin:test', { id: 'hb2', name: 'Otro' }, { name: 'x', url: srv.url, fileName: 'otro.nro' })
    await waitFor(events, (p) => p.state === 'downloading' && p.received > 0)
    await dl.cancel(key)
    assert.equal(events.at(-1)?.state, 'removed')
    assert.equal(dl.queue().length, 0)
    await new Promise((r) => setTimeout(r, 100))
    await assert.rejects(stat(join(dir, 'Otro')))
  } finally {
    srv.close()
    await rm(dir, { recursive: true, force: true })
  }
})
