import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calendarMonth, filterCatalog, similarTo, wishlistItems, yearsOf } from '../src/main/catalog.ts'
import { parsePlayTime } from '../src/main/eden.ts'
import type { TitleMeta } from '../src/shared/types.ts'

const meta = (titleId: string, name: string, extra: Partial<TitleMeta> = {}): TitleMeta => ({
  titleId, nsuId: 1, name, publisher: 'Nintendo', description: null, intro: null, releaseDate: null, genres: [],
  players: null, languages: [], ageRating: null, ratingContent: [], iconUrl: 'https://x/i.jpg', bannerUrl: null,
  screenshots: [], size: null, ...extra
})

test('parsePlayTime lee pares (Title ID, segundos) de 16 bytes', () => {
  const buf = Buffer.alloc(48)
  buf.writeBigUInt64LE(0x0100f43008c44000n, 0)
  buf.writeBigUInt64LE(215389n, 8)
  buf.writeBigUInt64LE(0x0100000000010000n, 16)
  buf.writeBigUInt64LE(0n, 24) // 0 segundos: se ignora
  buf.writeBigUInt64LE(0x0100f43008c44000n, 32)
  buf.writeBigUInt64LE(11n, 40) // repetido: se suma
  const pt = parsePlayTime(buf)
  assert.equal(pt.get('0100F43008C44000'), 215400)
  assert.equal(pt.has('0100000000010000'), false)
  assert.equal(parsePlayTime(Buffer.alloc(7)).size, 0)
})

test('filterCatalog: próximos, editora, jugadores, año y ocultar los míos', () => {
  const future = '2999-01-01'
  const all = [
    meta('A', 'Futuro', { releaseDate: future, players: 4 }),
    meta('B', 'Viejo', { releaseDate: '2018-02-02', publisher: 'SEGA', players: 1 }),
    meta('C', 'Fiesta', { releaseDate: '2024-05-05', players: 8, publisher: 'sega' })
  ]
  const none = new Set<string>()
  assert.deepEqual(filterCatalog(all, { sort: 'upcoming' }, none, none).map((m) => m.titleId), ['A'])
  assert.deepEqual(filterCatalog(all, { publisher: 'SEGA' }, none, none).map((m) => m.titleId), ['C', 'B'])
  assert.deepEqual(filterCatalog(all, { minPlayers: 4 }, none, none).map((m) => m.titleId), ['C', 'A'])
  assert.deepEqual(filterCatalog(all, { year: 2018 }, none, none).map((m) => m.titleId), ['B'])
  assert.deepEqual(filterCatalog(all, { hideOwned: true }, new Set(['C']), none).map((m) => m.titleId), ['B', 'A'])
  assert.deepEqual(yearsOf(all), [2999, 2024, 2018])
})

test('wishlistItems conserva el orden, quita repetidos y omite desconocidos', () => {
  const all = [meta('A', 'Alfa'), meta('B', 'Beta'), meta('C', 'Gamma')]
  const items = wishlistItems(['C', 'X', 'C', 'A'], all, new Set(['C']), new Map([['C', 3]]), new Map([['A', 88]]))
  assert.deepEqual(items.map((i) => i.titleId), ['C', 'A'])
  assert.ok(items.every((i) => i.wished))
  assert.deepEqual(items.map((i) => [i.owned, i.sold, i.metascore]), [[true, 3, null], [false, null, 88]])
  assert.deepEqual(wishlistItems([], all, new Set()), [])
  assert.deepEqual(wishlistItems(['X'], all, new Set()), [])
})

test('similarTo prioriza géneros compartidos y excluye el propio juego', () => {
  const target = meta('T', 'Objetivo', { genres: ['RPG', 'Aventura'] })
  const all = [
    target,
    meta('RPG2', 'Otro RPG', { genres: ['RPG', 'Aventura'] }),
    meta('MIX', 'Mezcla', { genres: ['RPG', 'Deportes', 'Carreras', 'Puzle'] }),
    meta('NADA', 'Deportes', { genres: ['Deportes'] }),
    meta('SINIMG', 'Sin imagen', { genres: ['RPG', 'Aventura'], iconUrl: null })
  ]
  const ids = similarTo(all, target).map((m) => m.titleId)
  assert.equal(ids[0], 'RPG2')
  assert.ok(!ids.includes('T') && !ids.includes('NADA') && !ids.includes('SINIMG'))
  assert.deepEqual(similarTo(all, target, 20, new Set(['RPG2'])).map((m) => m.titleId).includes('RPG2'), false)
  assert.deepEqual(similarTo(all, meta('X', 'Sin géneros')), [])
})

test('calendarMonth agrupa por día y prioriza tu lista', () => {
  const all = [
    meta('A', 'Zeta', { releaseDate: '2026-12-05' }),
    meta('B', 'Alfa', { releaseDate: '2026-12-05' }),
    meta('C', 'Otro mes', { releaseDate: '2027-01-10' }),
    meta('D', 'Antiguo', { releaseDate: '2017-03-03' })
  ]
  const cal = calendarMonth(all, '2026-12', new Set(), new Set(['A']))
  assert.deepEqual(cal.days.map((d) => d.date), ['2026-12-05'])
  assert.deepEqual(cal.days[0].items.map((i) => i.titleId), ['A', 'B'])
  assert.equal(cal.first, '2017-03')
  assert.equal(cal.last, '2027-01')
  assert.equal(calendarMonth(all, '2026-12', new Set(), new Set(['A']), true).days[0].items.length, 1)
})

test('isAdult detecta contenido sexual explícito y no la violencia', async () => {
  const { isAdult } = await import('../src/main/catalog.ts')
  assert.ok(isAdult(meta('A', 'X', { ratingContent: ['Desnudez', 'Temas sexuales'] })))
  assert.ok(isAdult(meta('B', 'Hentai Puzzle')))
  assert.ok(!isAdult(meta('C', 'Shooter', { ratingContent: ['Sangre', 'Violencia intensa'] })))
  assert.ok(!isAdult(meta('D', 'Insinuante', { ratingContent: ['Temas insinuantes'] })))
})

import { matchBestsellers, parseBestsellers, parseDts } from '../src/main/bestsellers.ts'

test('parseBestsellers lee título, ventas y fecha de lanzamiento', () => {
  const wt = `{| class="wikitable"
! scope="col" | Title
|-
! scope="row" | ''[[Mario Kart 8 Deluxe]]''
| {{nts|72.00}}{{nbsp}}million<ref name="titlesales"/>
| rowspan="10" | {{dts|September 30, 2026}}
| {{dts|April 28, 2017}}
|-
! scope="row" | [[Pokémon Scarlet and Violet|''Pokémon Scarlet'' and ''Violet'']]
| {{nts|28.66}}{{nbsp}}million<ref name=titlesales/>
| {{dts|November 18, 2022}}
|}`
  const list = parseBestsellers(wt)
  assert.deepEqual(list, [
    { title: 'Mario Kart 8 Deluxe', millions: 72, released: '2017-04-28' },
    { title: 'Pokémon Scarlet and Violet', millions: 28.66, released: '2022-11-18' }
  ])
  assert.equal(parseDts('{{dts|2017|04|28}}'), '2017-04-28')
})

test('matchBestsellers empareja en español por fecha y descarta parecidos', () => {
  const meta = (titleId: string, name: string, releaseDate: string) =>
    ({ titleId, name, releaseDate }) as unknown as import('../src/shared/types.ts').TitleMeta
  const all = [
    meta('A', 'Pokémon™ Escarlata', '2022-11-18'),
    meta('B', 'Pokémon™ Púrpura', '2022-11-18'),
    meta('C', 'Nintendo Switch™ Sports', '2022-04-29'),
    meta('D', 'Instant Sports Plus', '2022-04-28')
  ]
  const m = matchBestsellers(
    [
      { title: 'Pokémon Scarlet and Violet', millions: 28.66, released: '2022-11-18' },
      { title: 'Nintendo Switch Sports', millions: 18.32, released: '2022-04-29' }
    ],
    all
  )
  assert.deepEqual([...m.entries()].sort(), [['A', 28.66], ['B', 28.66], ['C', 18.32]])
})
