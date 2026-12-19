import { strict as assert } from 'node:assert'
import { mkdtemp, mkdir, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createCollection, deleteCollection, FAVORITES, normalizeCollections, renameCollection, toggleIn } from '../src/main/collections.ts'
import { listMods, parseDisabledAddOns, setAddOnDisabled, titleIdToDecimal } from '../src/main/mods.ts'
import { backupSave, listBackups, pruneBackups, restoreBackup } from '../src/main/saves.ts'
import { isShotOf, safeFileName, screenshotDirFromIni } from '../src/main/screenshots.ts'
import { computeStats, currentStreak, dayStart, longestStreak, secondsByDay } from '../src/main/stats.ts'

const ID = '0100A7C01B792000'
const USER = 'A2C12E8808A884E4641B282DD2F35D5F'

async function tempEden(): Promise<{ root: string; backups: string; save: string; done: () => Promise<void> }> {
  const base = await mkdtemp(join(tmpdir(), 'okio-extras-'))
  const root = join(base, 'eden')
  const save = join(root, 'nand', 'user', 'save', '0000000000000000', USER, ID)
  await mkdir(save, { recursive: true })
  await writeFile(join(save, 'slot1.dat'), 'partida 1')
  return { root, backups: join(base, 'backups'), save, done: () => rm(base, { recursive: true, force: true }) }
}

test('copia de la partida: se crea, se repite solo si cambió y se restaura', async () => {
  const t = await tempEden()
  try {
    const first = await backupSave(t.root, t.backups, ID, 'auto', 1_000_000)
    assert.ok(first)
    assert.equal(first.size, 'partida 1'.length)
    // Nada cambió: la copia automática no se repite.
    assert.equal(await backupSave(t.root, t.backups, ID, 'auto', 2_000_000), null)
    // Una manual sí.
    assert.ok(await backupSave(t.root, t.backups, ID, 'manual', 3_000_000))

    await writeFile(join(t.save, 'slot1.dat'), 'partida 2, más larga')
    await utimes(join(t.save, 'slot1.dat'), new Date(5_000_000), new Date(5_000_000))
    assert.ok(await backupSave(t.root, t.backups, ID, 'auto', 4_000_000))
    assert.equal((await listBackups(t.backups, ID)).length, 3)

    await restoreBackup(t.root, t.backups, ID, first.id, 6_000_000)
    assert.equal(await readFile(join(t.save, 'slot1.dat'), 'utf8'), 'partida 1')
    // Antes de restaurar se guardó la partida que había.
    const list = await listBackups(t.backups, ID)
    assert.equal(list[0].reason, 'restore')
    assert.equal(list.length, 4)
  } finally {
    await t.done()
  }
})

test('sin partida no hay copia, y un Title ID raro no toca el disco', async () => {
  const t = await tempEden()
  try {
    assert.equal(await backupSave(t.root, t.backups, '0100000000000000', 'manual'), null)
    assert.equal(await backupSave(t.root, t.backups, '../../etc', 'manual'), null)
    await assert.rejects(restoreBackup(t.root, t.backups, ID, '../x'))
  } finally {
    await t.done()
  }
})

test('las copias automáticas se limitan; las manuales se quedan', async () => {
  const t = await tempEden()
  try {
    for (let i = 0; i < 5; i++) {
      await writeFile(join(t.save, 'slot1.dat'), `partida ${'x'.repeat(i)}`)
      await backupSave(t.root, t.backups, ID, i === 0 ? 'manual' : 'auto', 1_000_000 + i * 1000)
    }
    assert.equal(await pruneBackups(t.backups, ID, 2), 2)
    const left = await listBackups(t.backups, ID)
    assert.deepEqual(
      left.map((b) => b.reason),
      ['auto', 'auto', 'manual']
    )
    assert.equal((await readdir(join(t.backups, ID))).length, 3)
  } finally {
    await t.done()
  }
})

const INI = [
  '[DisabledAddOns]',
  'size=1',
  '1\\title_id\\default=false',
  '1\\title_id=72057594037993472',
  '1\\disabled\\size=0',
  '',
  '[Controls]',
  'player_0_type=0',
  ''
].join('\r\n')

test('mods: Title ID en decimal y lectura de [DisabledAddOns]', () => {
  assert.equal(titleIdToDecimal('0100000000010000'), '72057594037993472')
  assert.deepEqual([...parseDisabledAddOns(INI)], [['72057594037993472', []]])
})

test('mods: desactivar y volver a activar sin tocar el resto del fichero', () => {
  const off = setAddOnDisabled(INI, ID, 'Mod 60 fps', true)
  assert.ok(off.includes('\r\n'))
  assert.deepEqual(parseDisabledAddOns(off).get(titleIdToDecimal(ID)), ['Mod 60 fps'])
  assert.ok(off.includes('2\\disabled\\1\\d\\default=false\r\n2\\disabled\\1\\d=Mod 60 fps'))
  assert.ok(off.includes('size=2'))
  assert.ok(off.endsWith('[Controls]\r\nplayer_0_type=0\r\n'))
  assert.ok(off.includes('\r\n\r\n[Controls]'))
  const twice = setAddOnDisabled(off, ID, 'Mod 60 fps', true)
  assert.deepEqual(parseDisabledAddOns(twice).get(titleIdToDecimal(ID)), ['Mod 60 fps'])
  const on = setAddOnDisabled(off, ID, 'Mod 60 fps', false)
  assert.deepEqual(parseDisabledAddOns(on).get(titleIdToDecimal(ID)), [])
  // El juego que ya estaba sigue igual.
  assert.deepEqual(parseDisabledAddOns(on).get('72057594037993472'), [])
})

test('mods: activar y desactivar deja el fichero idéntico', () => {
  const ini = INI.replace('\r\n\r\n[Controls]', '\r\n\r\n\r\n[Controls]')
  assert.equal(setAddOnDisabled(setAddOnDisabled(ini, '0100000000010000', 'X', true), '0100000000010000', 'X', false), ini)
})

test('mods: sin sección se crea al principio', () => {
  const out = setAddOnDisabled('[UI]\nx=1\n', ID, 'A', true)
  assert.ok(out.startsWith('[DisabledAddOns]\nsize=1\n'))
  assert.ok(out.endsWith('[UI]\nx=1\n'))
})

test('mods: lista carpetas no vacías con su estado', async () => {
  const t = await tempEden()
  try {
    const load = join(t.root, 'load', ID)
    await mkdir(join(load, 'Mod 60 fps', 'exefs'), { recursive: true })
    await mkdir(join(load, 'Traducción', 'romfs'), { recursive: true })
    await mkdir(join(load, 'Vacío'), { recursive: true })
    const ini = setAddOnDisabled(INI, ID, 'Traducción', true)
    const mods = await listMods(t.root, ini, ID)
    assert.deepEqual(
      mods.map((m) => [m.name, m.enabled, m.parts]),
      [
        ['Mod 60 fps', true, ['exefs']],
        ['Traducción', false, ['romfs']]
      ]
    )
  } finally {
    await t.done()
  }
})

test('capturas: carpeta de qt-config.ini y nombres de un juego', () => {
  assert.equal(screenshotDirFromIni('Screenshots\\screenshot_path=C:/Users/x/eden/screenshots\n', 'D:\\eden'), 'C:\\Users\\x\\eden\\screenshots')
  assert.equal(screenshotDirFromIni('', 'D:\\eden'), join('D:\\eden', 'screenshots'))
  assert.ok(isShotOf(`${ID}_2026-12-18_10-00-00-000.png`, ID))
  assert.ok(isShotOf(`${ID.toLowerCase()}_x.jpg`, ID))
  assert.ok(!isShotOf(`0100000000010000_x.png`, ID))
  assert.ok(!isShotOf(`${ID}_x.txt`, ID))
})

test('capturas: solo nombres de fichero sueltos', () => {
  assert.equal(safeFileName('a_b-1.png'), 'a_b-1.png')
  assert.equal(safeFileName('../a.png'), null)
  assert.equal(safeFileName('..\\a.png'), null)
  assert.equal(safeFileName('C:\\a.png'), null)
  assert.equal(safeFileName('.oculto.png'), null)
})

const H = 3_600_000
const D = 86_400_000

test('estadísticas: reparto por día y rachas', () => {
  const day = dayStart(new Date(2026, 11, 18, 12).getTime())
  const byDay = secondsByDay([{ titleId: ID, start: day - H, end: day + 2 * H }])
  assert.equal(byDay.get(dayStart(day - H)), 3600)
  assert.equal(byDay.get(day), 7200)
  const days = new Set([day, dayStart(day - D / 2), dayStart(day - (3 * D) / 2), dayStart(day - 5 * D)])
  assert.equal(currentStreak(days, day + 5 * H), 3)
  // Si hoy aún no has jugado, la racha de ayer sigue viva.
  assert.equal(currentStreak(days, day + D + H), 3)
  assert.equal(currentStreak(days, day + 2 * D + H), 0)
  assert.equal(longestStreak(days), 3)
})

test('estadísticas: semana, media y lo más jugado del mes', () => {
  const now = new Date(2026, 11, 18, 20).getTime()
  const at = (d: number, h: number) => new Date(2026, 11, d, h).getTime()
  const stats = computeStats(
    [
      { titleId: 'A', start: at(18, 10), end: at(18, 12) },
      { titleId: 'B', start: at(17, 10), end: at(17, 11) },
      { titleId: 'A', start: at(1, 10), end: at(1, 11) },
      { titleId: 'C', start: at(18, 13), end: at(18, 13) + 30_000 }, // no llegó a arrancar
      { titleId: 'B', start: new Date(2026, 10, 30, 10).getTime(), end: new Date(2026, 10, 30, 14).getTime() }
    ],
    now
  )
  assert.equal(stats.sessions, 4)
  assert.equal(stats.weekSeconds, 3 * 3600)
  assert.equal(stats.last7.length, 7)
  assert.equal(stats.last7[6].seconds, 2 * 3600)
  assert.equal(stats.streak, 2)
  assert.deepEqual(stats.topThisMonth, [
    { titleId: 'A', seconds: 3 * 3600 },
    { titleId: 'B', seconds: 3600 }
  ])
  assert.equal(stats.averageSessionSeconds, (8 * 3600) / 4)
})

test('colecciones: Favoritos siempre existe, primero', () => {
  const list = normalizeCollections([{ id: 'c1', name: 'Pendientes', titleIds: ['A', 'A', 3] }, 'basura'])
  assert.deepEqual(
    list.map((c) => [c.id, c.name, c.titleIds]),
    [
      [FAVORITES, 'Favoritos', []],
      ['c1', 'Pendientes', ['A']]
    ]
  )
  assert.equal(normalizeCollections(undefined).length, 1)
})

test('colecciones: meter, sacar, crear, renombrar y borrar', () => {
  let list = normalizeCollections([])
  list = toggleIn(list, FAVORITES, 'A')
  assert.deepEqual(list[0].titleIds, ['A'])
  list = toggleIn(list, FAVORITES, 'A')
  assert.deepEqual(list[0].titleIds, [])
  list = createCollection(list, '  Para   jugar en pareja ', 'B', 'c1')
  assert.deepEqual(list[1], { id: 'c1', name: 'Para jugar en pareja', titleIds: ['B'] })
  assert.equal(createCollection(list, 'para jugar en pareja', null, 'c2').length, 2)
  assert.equal(createCollection(list, '   ', null, 'c2').length, 2)
  list = renameCollection(list, 'c1', 'Cooperativos')
  assert.equal(list[1].name, 'Cooperativos')
  assert.equal(renameCollection(list, FAVORITES, 'Otra')[0].name, 'Favoritos')
  assert.equal(deleteCollection(list, FAVORITES).length, 2)
  assert.equal(deleteCollection(list, 'c1').length, 1)
})
