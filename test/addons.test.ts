import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import {
  HttpAddon,
  acceptsId,
  isAllowedDownloadUrl,
  normalizeAddonUrl,
  sanitizeManifest,
  sanitizeMeta,
  sanitizeSource
} from '../src/main/addons.ts'
import { fold, genresOf, queryCatalog } from '../src/main/catalog.ts'
import { safeName } from '../src/main/downloads.ts'
import { packageToMeta } from '../src/main/homebrew.ts'
import { addonGames } from '../src/main/library.ts'
import { parsePrice } from '../src/main/prices.ts'
import { extractEntry, listZip } from '../src/main/zip.ts'
import type { TitleMeta } from '../src/shared/types.ts'

test('normalizeAddonUrl acepta manifest o base, exige https salvo localhost', () => {
  assert.equal(normalizeAddonUrl('https://a.com/x/manifest.json'), 'https://a.com/x')
  assert.equal(normalizeAddonUrl(' https://a.com/x/ '), 'https://a.com/x')
  assert.equal(normalizeAddonUrl('http://localhost:7000/manifest.json'), 'http://localhost:7000')
  assert.throws(() => normalizeAddonUrl('http://a.com/manifest.json'), /https/)
  assert.throws(() => normalizeAddonUrl('file:///C:/x'), /https/)
  assert.throws(() => normalizeAddonUrl('nada'), /no válida/)
})

test('HttpAddon avisa cuando el addon local no está arrancado', async () => {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const port = address.port
  await new Promise<void>((resolve) => server.close(() => resolve()))
  const addon = new HttpAddon(`http://127.0.0.1:${port}`)
  await assert.rejects(addon.manifest(), /servidor esté arrancado/)
})

test('isAllowedDownloadUrl', () => {
  assert.ok(isAllowedDownloadUrl('https://x.com/a.zip'))
  assert.ok(isAllowedDownloadUrl('http://127.0.0.1:7000/files/a.nsp'))
  assert.ok(!isAllowedDownloadUrl('http://x.com/a.zip'))
  assert.ok(!isAllowedDownloadUrl('magnet:?xt=urn:btih:abc'))
  assert.ok(!isAllowedDownloadUrl('file:///C:/a'))
})

test('sanitizeManifest valida y filtra recursos', () => {
  const m = sanitizeManifest({
    id: 'x', name: 'X', resources: ['catalog', 'stream', 'source'],
    catalogs: [{ id: 'a', name: 'A' }, { id: 1 }], idPrefixes: ['0100', 3], logo: 'http://inseguro/logo.png'
  })
  assert.deepEqual(m.resources, ['catalog', 'source'])
  assert.deepEqual(m.catalogs, [{ id: 'a', name: 'A' }])
  assert.deepEqual(m.idPrefixes, ['0100'])
  assert.equal(m.logo, undefined)
  assert.throws(() => sanitizeManifest({ name: 'sin id' }))
  assert.ok(acceptsId(m, '0100ABCD00000000'))
  assert.ok(!acceptsId(m, 'otra-cosa'))
})

test('sanitizeMeta/Source descartan datos inválidos', () => {
  assert.equal(sanitizeMeta({ id: 'a' }), null)
  const meta = sanitizeMeta({ id: 'a', name: 'A', poster: 'javascript:alert(1)', screenshots: ['https://x/1.png', 'ftp://y'] })
  assert.equal(meta?.poster, undefined)
  assert.deepEqual(meta?.screenshots, ['https://x/1.png'])
  assert.equal(sanitizeSource({ url: 'magnet:?xt=1', fileName: 'a.nsp' }), null)
  assert.deepEqual(sanitizeSource({ url: 'https://x/a.zip', fileName: 'a.nro', size: -1, extract: 'switch/a.nro' }), {
    name: 'Descarga', url: 'https://x/a.zip', fileName: 'a.nro', size: undefined, extract: 'switch/a.nro'
  })
})

test('safeName no deja escapar de la carpeta', () => {
  assert.equal(safeName('..\\..\\Windows\\evil.exe'), 'evil.exe')
  assert.equal(safeName('../../x'), 'x')
  assert.equal(safeName('a:b*c?.nro'), 'a_b_c_.nro')
  assert.equal(safeName('...'), 'descarga')
})

test('zip: lista y extrae entradas deflate y store', async () => {
  const files = [
    { name: 'info.json', data: Buffer.from('{"a":1}'), method: 0 },
    { name: 'switch/game/game.nro', data: Buffer.from('NRO0'.repeat(1000)), method: 8 }
  ]
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const f of files) {
    const comp = f.method === 8 ? deflateRawSync(f.data) : f.data
    const name = Buffer.from(f.name)
    const lh = Buffer.alloc(30)
    lh.writeUInt32LE(0x04034b50, 0)
    lh.writeUInt16LE(f.method, 8)
    lh.writeUInt32LE(comp.length, 18)
    lh.writeUInt32LE(f.data.length, 22)
    lh.writeUInt16LE(name.length, 26)
    const ch = Buffer.alloc(46)
    ch.writeUInt32LE(0x02014b50, 0)
    ch.writeUInt16LE(f.method, 10)
    ch.writeUInt32LE(comp.length, 20)
    ch.writeUInt32LE(f.data.length, 24)
    ch.writeUInt16LE(name.length, 28)
    ch.writeUInt32LE(offset, 42)
    locals.push(lh, name, comp)
    centrals.push(ch, name)
    offset += 30 + name.length + comp.length
  }
  const cd = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(files.length, 8)
  eocd.writeUInt16LE(files.length, 10)
  eocd.writeUInt32LE(cd.length, 12)
  eocd.writeUInt32LE(offset, 16)
  const dir = await mkdtemp(join(tmpdir(), 'okio-zip-'))
  const zip = join(dir, 't.zip')
  await writeFile(zip, Buffer.concat([...locals, cd, eocd]))
  assert.deepEqual((await listZip(zip)).map((e) => e.name), ['info.json', 'switch/game/game.nro'])
  await extractEntry(zip, '/switch/game/game.nro', join(dir, 'out.nro'))
  assert.equal(await readFile(join(dir, 'out.nro'), 'utf8'), 'NRO0'.repeat(1000))
  await assert.rejects(extractEntry(zip, 'no.nro', join(dir, 'x')), /no está/)
})

const meta = (titleId: string, name: string, extra: Partial<TitleMeta> = {}): TitleMeta => ({
  titleId, nsuId: 1, name, publisher: 'Nintendo', description: null, intro: null, releaseDate: null, genres: [],
  players: null, languages: [], ageRating: null, ratingContent: [], iconUrl: null, bannerUrl: null, screenshots: [],
  size: null, ...extra
})

test('queryCatalog busca sin acentos, filtra, ordena y pagina', () => {
  const all = [
    meta('A', 'Pokémon™ Legends', { releaseDate: '2025-10-16', genres: ['RPG'] }),
    meta('B', 'Zelda', { releaseDate: '2023-05-12', genres: ['Aventura'] }),
    meta('C', 'Futuro', { releaseDate: '2099-01-01' }),
    meta('D', 'Antiguo', { releaseDate: '2017-03-03', genres: ['RPG'] })
  ]
  const owned = new Set(['B'])
  const wished = new Set(['D'])
  assert.deepEqual(queryCatalog(all, { search: 'pokemon' }, owned, wished).items.map((i) => i.titleId), ['A'])
  assert.deepEqual(queryCatalog(all, {}, owned, wished).items.map((i) => i.titleId), ['A', 'B', 'D', 'C'])
  assert.deepEqual(queryCatalog(all, { sort: 'name' }, owned, wished).items.map((i) => i.name)[0], 'Antiguo')
  assert.deepEqual(queryCatalog(all, { genre: 'RPG' }, owned, wished).total, 2)
  assert.deepEqual(queryCatalog(all, { wishlistOnly: true }, owned, wished).items.map((i) => i.titleId), ['D'])
  const page = queryCatalog(all, { offset: 1, limit: 2 }, owned, wished)
  assert.equal(page.total, 4)
  assert.deepEqual(page.items.map((i) => [i.titleId, i.owned]), [['B', true], ['D', false]])
  assert.deepEqual(genresOf(all), ['RPG', 'Aventura'])
  assert.equal(fold('Pokémon™'), 'pokemon')
})

test('packageToMeta (homebrew) y addonGames', () => {
  const m = packageToMeta({ name: '100boxesNX', title: '100 Boxes NX', category: 'game', updated: '01/02/2020', details: 'a\\nb', screens: 1 })
  assert.equal(m.name, '100 Boxes NX')
  assert.equal(m.releaseDate, '2020-02-01')
  assert.equal(m.description, 'a\nb')
  assert.equal(m.screenshots?.length, 2)
  const games = addonGames(
    [
      { key: 'addon:builtin:homebrew#x', name: 'X', path: 'C:/z/x.nro' },
      { key: 'addon:builtin:homebrew#gone', name: 'Borrado', path: 'C:/z/gone.nro' }
    ],
    (p) => (p.includes('gone') ? null : 10)
  )
  assert.equal(games.length, 1)
  assert.equal(games[0].baseFile?.path, 'C:/z/x.nro')
})

test('parsePrice con y sin oferta', () => {
  assert.deepEqual(parsePrice({ sales_status: 'onsale', regular_price: { amount: '$59.99' } }), {
    regular: '$59.99', sale: null, saleEnds: null, status: 'onsale'
  })
  assert.equal(
    parsePrice({ regular_price: { amount: '$59.99' }, discount_price: { amount: '$39.99', end_datetime: '2026-12-31T07:59:59Z' } })?.sale,
    '$39.99'
  )
  assert.equal(parsePrice(undefined), null)
})
