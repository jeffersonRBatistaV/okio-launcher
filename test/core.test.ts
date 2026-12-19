import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { classify, normalizeTitleId } from '../src/main/titleid.ts'
import { parseGameDirs } from '../src/main/eden.ts'
import { titleIdFromFileName, titleIdFromPfs0, versionFromFileName } from '../src/main/nsp.ts'
import { buildIndex } from '../src/main/titledb.ts'
import { groupGames } from '../src/main/library.ts'

test('classify: base, update y DLC', () => {
  assert.deepEqual(classify('0100A7C01B792000'), { kind: 'base', baseId: '0100A7C01B792000' })
  assert.deepEqual(classify('0100A7C01B792800'), { kind: 'update', baseId: '0100A7C01B792000' })
  assert.deepEqual(classify('0100F2C0115B7001'), { kind: 'dlc', baseId: '0100F2C0115B6000' })
  assert.deepEqual(classify('0100000000010000'), { kind: 'base', baseId: '0100000000010000' })
})

test('normalizeTitleId', () => {
  assert.equal(normalizeTitleId('0100a7c01b792000'), '0100A7C01B792000')
  assert.equal(normalizeTitleId('nope'), null)
})

test('parseGameDirs ignora SDMC/NAND y respeta el orden', () => {
  const ini = [
    'Paths\\gamedirs\\size=4',
    'Paths\\gamedirs\\1\\path=SDMC',
    'Paths\\gamedirs\\1\\deep_scan=false',
    'Paths\\gamedirs\\2\\path=UserNAND',
    'Paths\\gamedirs\\10\\path=C:/b',
    'Paths\\gamedirs\\3\\path=C:/a',
    'Paths\\gamedirs\\3\\deep_scan=true',
    'Paths\\gamedirs\\3\\deep_scan\\default=false'
  ].join('\r\n')
  assert.deepEqual(parseGameDirs(ini), [
    { path: 'C:/a', deepScan: true },
    { path: 'C:/b', deepScan: false }
  ])
})

test('título y versión desde el nombre del fichero', () => {
  const n = 'Minecraft Dungeons 2 [0100A7C01B792800][v131072][Update].nsp'
  assert.equal(titleIdFromFileName(n), '0100A7C01B792800')
  assert.equal(versionFromFileName(n), 131072)
  assert.equal(titleIdFromFileName('juego.nsp'), null)
})

test('titleIdFromPfs0 lee el Title ID del ticket', async () => {
  const names = ['abcdef.nca', '0100a7c01b7920000000000000000000.tik', 'x.cert']
  const table = Buffer.from(names.join('\0') + '\0')
  const head = Buffer.alloc(16)
  head.write('PFS0', 0, 'ascii')
  head.writeUInt32LE(names.length, 4)
  head.writeUInt32LE(table.length, 8)
  const file = join(await mkdtemp(join(tmpdir(), 'okio-')), 'game.nsp')
  await writeFile(file, Buffer.concat([head, Buffer.alloc(names.length * 24), table]))
  assert.equal(await titleIdFromPfs0(file), '0100A7C01B792000')
})

test('buildIndex se queda con juegos base, sin demos, y la mejor entrada', () => {
  const idx = buildIndex({
    '1': { nsuId: 1, id: '0100A7C01B792000', name: 'Juego', releaseDate: 20230512 },
    '2': { nsuId: 2, id: '0100A7C01B792000', name: 'Juego', iconUrl: 'https://x/i.jpg' },
    '3': { nsuId: 3, id: '0100A7C01B793001', name: 'DLC' },
    '4': { nsuId: 4, id: '0100000000020000', name: 'Demo', isDemo: true },
    '5': { nsuId: 5, id: null, name: 'Sin id' },
    '6': { nsuId: 6, id: '0100000000030000', name: 'Zelda Demo for KIOSK' }
  })
  assert.deepEqual(Object.keys(idx), ['0100A7C01B792000'])
  assert.equal(idx['0100A7C01B792000'].nsuId, 2)
})

test('groupGames agrupa updates y DLC bajo el base', () => {
  const f = (titleId: string, kind: 'base' | 'update' | 'dlc', version: number | null = null) => ({
    path: `C:/g/${titleId}.nsp`, fileName: `Mi Juego [${titleId}].nsp`, titleId, kind, version, size: 1
  })
  const games = groupGames(
    [f('0100A7C01B792800', 'update', 65536), f('0100A7C01B792000', 'base'), f('0100A7C01B793001', 'dlc'), f('0100A7C01B792800', 'update', 131072)],
    () => null
  )
  assert.equal(games.length, 1)
  assert.equal(games[0].baseFile?.titleId, '0100A7C01B792000')
  assert.deepEqual(games[0].updates.map((u) => u.version), [131072, 65536])
  assert.equal(games[0].dlc.length, 1)
  assert.equal(games[0].name, 'Mi Juego')
})
