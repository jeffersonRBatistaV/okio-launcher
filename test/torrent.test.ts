import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { sanitizeSource } from '../src/main/addons.ts'
import { cleanTrackers, normalizeInfoHash, parseMagnet } from '../src/main/magnet.ts'
import {
  bencode,
  bdecode,
  chooseFile,
  extractInfoRaw,
  neededPieces,
  parseTorrentInfo
} from '../src/main/torrent.ts'

function sha1(data: Buffer): Buffer {
  return createHash('sha1').update(data).digest()
}

function sampleTorrent() {
  const data = Buffer.from('abcdefgh')
  const info = {
    name: 'Juego [0100].nsp',
    'piece length': 4,
    pieces: Buffer.concat([sha1(Buffer.from('abcd')), sha1(Buffer.from('efgh'))]),
    length: data.length
  }
  return { data, info }
}

test('magnet: parseo de hex/base32, trackers y normalización', () => {
  const hex = 'a'.repeat(40)
  assert.equal(normalizeInfoHash(hex.toUpperCase()), hex)
  assert.equal(normalizeInfoHash('A'.repeat(32)), '0'.repeat(40))
  assert.equal(normalizeInfoHash('xyz'), null)

  const parsed = parseMagnet(
    `magnet:?xt=urn:btih:${hex.toUpperCase()}&dn=Juego+Switch.nsp&tr=udp%3A%2F%2Ftracker.example%3A6969%2Fannounce&tr=tracker:https://t2.example/announce`
  )
  assert.equal(parsed?.infoHash, hex)
  assert.equal(parsed?.name, 'Juego Switch.nsp')
  assert.deepEqual(parsed?.trackers, [
    'udp://tracker.example:6969/announce',
    'https://t2.example/announce'
  ])
  assert.equal(parseMagnet('magnet:?xt=1'), null)
  assert.deepEqual(cleanTrackers(['dht:x', 'nada', 'tracker:udp://a.example:80/x', 'udp://a.example:80/x']), [
    'udp://a.example:80/x'
  ])
})

test('bencode y .torrent: extrae el info exacto y parsea ficheros', () => {
  const { info } = sampleTorrent()
  const infoBytes = bencode(info)
  const torrent = bencode({ announce: 'udp://tracker.example:1337/announce', info })
  const raw = extractInfoRaw(torrent)
  assert.ok(raw)
  assert.deepEqual(raw, infoBytes)

  const decoded = bdecode(torrent) as any
  assert.equal(decoded.announce.toString('utf8'), 'udp://tracker.example:1337/announce')

  const parsed = parseTorrentInfo(raw!, sha1(raw!).toString('hex'))
  assert.ok(parsed)
  assert.equal(parsed.name, 'Juego [0100].nsp')
  assert.equal(parsed.totalLength, 8)
  assert.equal(parsed.files.length, 1)
  assert.equal(parsed.single, true)
  assert.deepEqual(neededPieces(parsed, parsed.files[0]), [0, 1])
  assert.equal(parseTorrentInfo(Buffer.from('no es bencode')), null)
})

test('chooseFile: fileIdx, nombre preferido y mejor juego; neededPieces en multi-fichero', () => {
  const part1 = Buffer.from('abcd')
  const part2 = Buffer.from('efgh')
  const infoBytes = bencode({
    name: 'Pack',
    'piece length': 4,
    pieces: Buffer.concat([sha1(part1), sha1(part2)]),
    files: [
      { length: 4, path: [Buffer.from('Pack'), Buffer.from('readme.txt')] },
      { length: 4, path: [Buffer.from('Pack'), Buffer.from('Juego.nsp')] }
    ]
  })
  const info = parseTorrentInfo(infoBytes)
  assert.ok(info)
  assert.equal(info.single, false)
  assert.equal(chooseFile(info, 0)?.name, 'readme.txt')
  assert.equal(chooseFile(info, 1)?.name, 'Juego.nsp')
  assert.equal(chooseFile(info, undefined, 'juego.nsp')?.name, 'Juego.nsp')
  assert.equal(chooseFile(info)?.name, 'Juego.nsp')
  const game = chooseFile(info, 1)!
  assert.deepEqual(neededPieces(info, game), [1])
})

test('sanitizeSource: streams Torrentio con infoHash y magnet', () => {
  const hash = 'B'.repeat(40)
  const stream = sanitizeSource({
    name: 'Torrentio\n1080p',
    title: 'Juego [0100].nsp\n👤 50 💾 2 GB',
    infoHash: hash,
    fileIdx: 1,
    behaviorHints: { filename: 'Juego [0100].nsp' },
    sources: ['tracker:udp://t.example:1337/announce', 'dht:abcdef']
  })
  assert.ok(stream)
  assert.equal(stream.infoHash, hash.toLowerCase())
  assert.equal(stream.fileName, 'Juego [0100].nsp')
  assert.equal(stream.fileIdx, 1)
  assert.deepEqual(stream.trackers, ['udp://t.example:1337/announce'])
  assert.match(stream.description ?? '', /Juego \[0100\]\.nsp/)

  const magnet = sanitizeSource({
    url: `magnet:?xt=urn:btih:${hash}&dn=Juego+Switch.nsp&tr=udp%3A%2F%2Ftracker.example%3A6969%2Fannounce`,
    name: 'Magnet'
  })
  assert.ok(magnet)
  assert.equal(magnet.infoHash, hash.toLowerCase())
  assert.equal(magnet.fileName, 'Juego Switch.nsp')
  assert.deepEqual(magnet.trackers, ['udp://tracker.example:6969/announce'])
  assert.equal(sanitizeSource({ infoHash: 'xyz' }), null)
  assert.equal(sanitizeSource({ infoHash: 'xyz', url: 'https://x' }), null)
})
