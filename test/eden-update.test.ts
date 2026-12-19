import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32 } from 'node:zlib'
import { compareVersions, pickRelease, removeOldVersions, versionFromPath } from '../src/main/eden-update.ts'
import { entryTarget, extractAll } from '../src/main/zip.ts'

test('compareVersions: números y rc', () => {
  assert.equal(compareVersions('v0.2.1', 'v0.2.0'), 1)
  assert.equal(compareVersions('v0.2.0', 'v0.10.0'), -1)
  assert.equal(compareVersions('v0.2.0', 'v0.2.0-rc2'), 1)
  assert.equal(compareVersions('v0.2.0-rc1', 'v0.2.0-rc2'), -1)
  assert.equal(compareVersions('v1.0.0', 'v1.0.0'), 0)
})

test('versionFromPath: carpeta del zip oficial y carpeta gestionada', () => {
  assert.equal(versionFromPath('C:\\Users\\x\\Downloads\\Eden-Windows-v0.2.1-amd64-msvc-standard\\eden.exe'), 'v0.2.1')
  assert.equal(versionFromPath('C:\\Users\\x\\AppData\\Local\\Okio\\eden\\v0.3.0\\eden.exe'), 'v0.3.0')
  assert.equal(versionFromPath('C:\\Games\\Eden\\eden.exe'), null)
})

const asset = (name: string, host = 'stable.eden-emu.dev') => ({ name, browser_download_url: `https://${host}/x/${name}` })

test('pickRelease: última estable, zip de Windows de la arquitectura, solo hosts oficiales', () => {
  const releases = [
    { tag_name: 'v0.3.0-rc1', prerelease: false, draft: false, assets: [asset('Eden-Windows-v0.3.0-rc1-amd64-msvc-standard.zip')] },
    { tag_name: 'v0.2.0', assets: [asset('Eden-Windows-v0.2.0-amd64-msvc-standard.zip')] },
    {
      tag_name: 'v0.2.1',
      published_at: '2026-06-01',
      assets: [
        asset('Eden-Windows-v0.2.1-amd64-clang-pgo.zip'),
        asset('Eden-Windows-v0.2.1-amd64-msvc-standard.zip'),
        asset('Eden-Windows-v0.2.1-arm64-clang-standard.zip')
      ]
    },
    { tag_name: 'v0.9.9', draft: true, assets: [asset('Eden-Windows-v0.9.9-amd64-msvc-standard.zip')] }
  ]
  const x64 = pickRelease(releases, 'x64')
  assert.equal(x64?.version, 'v0.2.1')
  assert.equal(x64?.fileName, 'Eden-Windows-v0.2.1-amd64-msvc-standard.zip')
  assert.equal(pickRelease(releases, 'arm64')?.fileName, 'Eden-Windows-v0.2.1-arm64-clang-standard.zip')
  assert.equal(pickRelease([{ tag_name: 'v1.0.0', assets: [asset('Eden-Windows-v1.0.0-amd64-msvc-standard.zip', 'evil.example')] }], 'x64'), null)
  assert.equal(pickRelease({ message: 'not found' }, 'x64'), null)
})

test('entryTarget rechaza rutas que se salen de la carpeta', () => {
  const dir = join(tmpdir(), 'dest')
  assert.equal(entryTarget(dir, 'eden.exe'), join(dir, 'eden.exe'))
  assert.equal(entryTarget(dir, 'LICENSES/GPL.txt'), join(dir, 'LICENSES', 'GPL.txt'))
  for (const bad of ['../x.exe', 'a/../../x', '/abs', 'C:/Windows/x', '..\\x.exe', '']) assert.equal(entryTarget(dir, bad), null, bad)
})

/** Zip mínimo sin compresión (método 0), para las pruebas. */
function makeZip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text)
    const n = Buffer.from(name)
    const crc = crc32(data)
    const lh = Buffer.alloc(30)
    lh.writeUInt32LE(0x04034b50, 0)
    lh.writeUInt32LE(crc, 14)
    lh.writeUInt32LE(data.length, 18)
    lh.writeUInt32LE(data.length, 22)
    lh.writeUInt16LE(n.length, 26)
    const ch = Buffer.alloc(46)
    ch.writeUInt32LE(0x02014b50, 0)
    ch.writeUInt32LE(crc, 16)
    ch.writeUInt32LE(data.length, 20)
    ch.writeUInt32LE(data.length, 24)
    ch.writeUInt16LE(n.length, 28)
    ch.writeUInt32LE(offset, 42)
    locals.push(lh, n, data)
    central.push(ch, n)
    offset += 30 + n.length + data.length
  }
  const cd = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(files).length, 8)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(cd.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, end])
}

test('extractAll extrae carpetas y rechaza zips con rutas peligrosas', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'okio-zip-'))
  try {
    await writeFile(join(dir, 'ok.zip'), makeZip({ 'eden.exe': 'MZ', 'LICENSES/GPL.txt': 'gpl' }))
    await extractAll(join(dir, 'ok.zip'), join(dir, 'out'))
    assert.equal(await readFile(join(dir, 'out', 'eden.exe'), 'utf8'), 'MZ')
    assert.equal(await readFile(join(dir, 'out', 'LICENSES', 'GPL.txt'), 'utf8'), 'gpl')

    await writeFile(join(dir, 'bad.zip'), makeZip({ 'eden.exe': 'MZ', '../fuera.txt': 'x' }))
    await assert.rejects(extractAll(join(dir, 'bad.zip'), join(dir, 'out2')), /Ruta no válida/)
    assert.equal(existsSync(join(dir, 'fuera.txt')), false)
    assert.equal(existsSync(join(dir, 'out2', 'eden.exe')), false)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('removeOldVersions solo borra carpetas de versión', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'okio-eden-'))
  try {
    for (const d of ['v0.2.0', 'v0.2.1', 'otra']) await mkdir(join(dir, d))
    await removeOldVersions(dir, 'v0.2.1')
    assert.equal(existsSync(join(dir, 'v0.2.0')), false)
    assert.equal(existsSync(join(dir, 'v0.2.1')), true)
    assert.equal(existsSync(join(dir, 'otra')), true)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('installRelease descarga, extrae y deja eden.exe en la carpeta de la versión', async () => {
  const { createServer } = await import('node:http')
  const { installRelease } = await import('../src/main/eden-update.ts')
  const zip = makeZip({ 'eden.exe': 'MZ-nuevo', 'eden-cli.exe': 'MZ' })
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'content-length': zip.length })
    res.end(zip)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as { port: number }).port
  const dir = await mkdtemp(join(tmpdir(), 'okio-eden-'))
  try {
    let lastTotal = 0
    const exe = await installRelease(
      { version: 'v9.9.9', url: `http://127.0.0.1:${port}/e.zip`, fileName: 'e.zip', publishedAt: '' },
      dir,
      (_r, t) => (lastTotal = t)
    )
    assert.equal(exe, join(dir, 'v9.9.9', 'eden.exe'))
    assert.equal(await readFile(exe, 'utf8'), 'MZ-nuevo')
    assert.equal(lastTotal, zip.length)
    assert.equal(existsSync(join(dir, 'v9.9.9.part.zip')), false)
    assert.equal(existsSync(join(dir, 'v9.9.9.tmp')), false)
  } finally {
    server.close()
    await rm(dir, { recursive: true, force: true })
  }
})
