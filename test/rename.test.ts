import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dirToUse, migrateFromZipert, rewriteJsonPaths } from '../src/main/rename.ts'

test('rewriteJsonPaths solo cambia rutas que empiezan por la carpeta movida', () => {
  const moves = [{ from: 'C:\\Users\\a\\Zipert', to: 'C:\\Users\\a\\Okio' }]
  const json = JSON.stringify({ p: 'C:\\Users\\a\\Zipert\\Juego\\x.nro', d: 'C:\\Users\\a\\Zipert', other: 'C:\\Users\\a\\ZipertExtra\\y' })
  const out = JSON.parse(rewriteJsonPaths(json, moves))
  assert.equal(out.p, 'C:\\Users\\a\\Okio\\Juego\\x.nro')
  assert.equal(out.d, 'C:\\Users\\a\\Okio')
  assert.equal(out.other, 'C:\\Users\\a\\ZipertExtra\\y')
})

test('migrateFromZipert mueve las tres carpetas y corrige las rutas guardadas', async () => {
  const root = await mkdtemp(join(tmpdir(), 'okio-mig-'))
  const dirs = { appData: join(root, 'Roaming'), home: join(root, 'home'), localAppData: join(root, 'Local') }
  try {
    await mkdir(join(dirs.appData, 'zipert'), { recursive: true })
    await mkdir(join(dirs.home, 'Zipert', 'Juego'), { recursive: true })
    await mkdir(join(dirs.localAppData, 'Zipert', 'eden', 'v0.2.1'), { recursive: true })
    const oldExe = join(dirs.localAppData, 'Zipert', 'eden', 'v0.2.1', 'eden.exe')
    await writeFile(join(dirs.appData, 'zipert', 'settings.json'), JSON.stringify({ edenExe: oldExe, extraDirs: ['D:\\Juegos'] }))
    const oldNro = join(dirs.home, 'Zipert', 'Juego', 'x.nro')
    await writeFile(join(dirs.home, 'Zipert', 'zipert-installed.json'), JSON.stringify([{ path: oldNro }]))

    const moved = migrateFromZipert(dirs)
    assert.equal(moved.length, 3)
    assert.equal(existsSync(join(dirs.appData, 'zipert')), false)
    const settings = JSON.parse(await readFile(join(dirs.appData, 'Okio', 'settings.json'), 'utf8'))
    assert.equal(settings.edenExe, join(dirs.localAppData, 'Okio', 'eden', 'v0.2.1', 'eden.exe'))
    assert.deepEqual(settings.extraDirs, ['D:\\Juegos'])
    const items = JSON.parse(await readFile(join(dirs.home, 'Okio', 'okio-installed.json'), 'utf8'))
    assert.equal(items[0].path, join(dirs.home, 'Okio', 'Juego', 'x.nro'))

    // Una segunda vez no hace nada.
    assert.equal(migrateFromZipert(dirs).length, 0)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('migrateFromZipert no pisa una carpeta nueva que ya existe', async () => {
  const root = await mkdtemp(join(tmpdir(), 'okio-mig-'))
  const dirs = { appData: join(root, 'Roaming'), home: join(root, 'home'), localAppData: join(root, 'Local') }
  try {
    await mkdir(join(dirs.home, 'Zipert'), { recursive: true })
    await mkdir(join(dirs.home, 'Okio'), { recursive: true })
    assert.equal(migrateFromZipert(dirs).length, 0)
    assert.equal(existsSync(join(dirs.home, 'Zipert')), true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('dirToUse se queda con la carpeta vieja si no se pudo mover', async () => {
  const root = await mkdtemp(join(tmpdir(), 'okio-mig-'))
  try {
    const oldDir = join(root, 'zipert')
    const newDir = join(root, 'Okio')
    assert.equal(dirToUse(oldDir, newDir), newDir)
    await mkdir(oldDir)
    assert.equal(dirToUse(oldDir, newDir), oldDir)
    await mkdir(newDir)
    assert.equal(dirToUse(oldDir, newDir), newDir)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
