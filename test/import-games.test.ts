import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isGameFile, isInside, planImport } from '../src/main/import-games.ts'

const sizes = (m: Record<string, number>) => (p: string) => m[p.toLowerCase()] ?? null

test('isGameFile: solo .nsp, .nsz, .xci y .xcz, sin importar mayúsculas', () => {
  assert.equal(isGameFile('C:\\a\\Juego [0100000000010000].NSP'), true)
  assert.equal(isGameFile('x.xcz'), true)
  assert.equal(isGameFile('x.zip'), false)
  assert.equal(isGameFile('nsp'), false)
})

test('isInside: compara rutas de Windows sin mayúsculas', () => {
  assert.equal(isInside('C:\\Juegos\\sub\\a.nsp', 'c:\\juegos'), true)
  assert.equal(isInside('C:\\JuegosOtros\\a.nsp', 'C:\\Juegos'), false)
  assert.equal(isInside('D:\\a.nsp', 'C:\\Juegos'), false)
})

test('planImport: copia los juegos, ignora el resto y salta lo que ya se escanea (también según el escaneo profundo)', () => {
  const plan = planImport(
    ['C:\\Down\\a.nsp', 'C:\\Down\\leeme.txt', 'C:\\Juegos\\b.xci', 'C:\\Okio\\sub\\c.nsp', 'C:\\Juegos\\sub\\d.nsp'],
    'C:\\Okio',
    [{ path: 'C:\\Juegos', deepScan: false }],
    sizes({ 'c:\\down\\a.nsp': 10, 'c:\\juegos\\sub\\d.nsp': 3 })
  )
  assert.deepEqual(plan.copy, [
    { from: 'C:\\Down\\a.nsp', to: 'C:\\Okio\\a.nsp' },
    // Eden no mira en subcarpetas sin escaneo profundo: hay que copiarlo.
    { from: 'C:\\Juegos\\sub\\d.nsp', to: 'C:\\Okio\\d.nsp' }
  ])
  assert.deepEqual(plan.ignored, ['C:\\Down\\leeme.txt'])
  assert.deepEqual(plan.already, ['C:\\Juegos\\b.xci', 'C:\\Okio\\sub\\c.nsp'])
})

test('planImport: mismo nombre y tamaño ya está; otro tamaño se renombra', () => {
  const plan = planImport(
    ['C:\\A\\x.nsp', 'C:\\B\\y.nsp', 'C:\\C\\y.nsp'],
    'C:\\Okio',
    [],
    sizes({ 'c:\\a\\x.nsp': 5, 'c:\\okio\\x.nsp': 5, 'c:\\b\\y.nsp': 7, 'c:\\okio\\y.nsp': 9, 'c:\\c\\y.nsp': 8 })
  )
  assert.deepEqual(plan.already, ['C:\\A\\x.nsp'])
  assert.deepEqual(plan.copy, [
    { from: 'C:\\B\\y.nsp', to: 'C:\\Okio\\y (2).nsp' },
    { from: 'C:\\C\\y.nsp', to: 'C:\\Okio\\y (3).nsp' }
  ])
})

test('copyWithProgress: copia el fichero entero y avisa del porcentaje', async () => {
  const { mkdtemp, writeFile, readFile, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { copyWithProgress } = await import('../src/main/import-games.ts')
  const dir = await mkdtemp(join(tmpdir(), 'okio-copy-'))
  try {
    const data = Buffer.alloc(3 << 20, 7)
    await writeFile(join(dir, 'a.nsp'), data)
    const seen: number[] = []
    await copyWithProgress(join(dir, 'a.nsp'), join(dir, 'b.nsp'), (p) => seen.push(p), 0)
    assert.deepEqual(await readFile(join(dir, 'b.nsp')), data)
    assert.ok(seen.length >= 2 && seen.at(-1) === 100 && seen.every((p, i) => i === 0 || p >= seen[i - 1]))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
