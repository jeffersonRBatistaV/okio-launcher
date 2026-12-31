import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cloudSavesRoot, detectClouds, hydrate, latestShared, pickNewer } from '../src/main/cloud.ts'
import { backupSave, listBackups, restoreBackup, saveState } from '../src/main/saves.ts'
import type { SaveBackup } from '../src/shared/types.ts'

const ID = '0100A7C01B792000'

test('detectClouds: OneDrive por variables, Google Drive por unidad, sin repetir', () => {
  const have = new Set(['C:\\Users\\yo\\OneDrive', 'G:\\Mi unidad', 'H:\\My Drive'])
  const found = detectClouds(
    { OneDrive: 'C:\\Users\\yo\\OneDrive', OneDriveConsumer: 'C:\\Users\\yo\\OneDrive\\', OneDriveCommercial: 'C:\\Users\\yo\\OneDrive - Empresa' },
    (p) => have.has(p.replace(/\\$/, ''))
  )
  assert.deepEqual(
    found.map((f) => [f.provider, f.path]),
    [
      ['onedrive', 'C:\\Users\\yo\\OneDrive\\'],
      ['gdrive', 'G:\\Mi unidad'],
      ['gdrive', 'H:\\My Drive']
    ]
  )
  assert.deepEqual(detectClouds({}, () => false), [])
  assert.equal(cloudSavesRoot('G:\\Mi unidad'), join('G:\\Mi unidad', 'Okio', 'saves'))
})

test('pickNewer: solo copias más nuevas de otro PC y distintas', () => {
  const b = (createdAt: number, device?: string, fingerprint = 'x'): SaveBackup => ({ id: 'b', createdAt, size: 1, reason: 'auto', fingerprint, device })
  const local = { newest: 1_000_000, fingerprint: 'aqui' }
  assert.equal(pickNewer(local, null, 'PC1'), null)
  assert.equal(pickNewer(local, b(9_000_000, 'PC1'), 'PC1'), null, 'del mismo PC')
  assert.equal(pickNewer(local, b(9_000_000), 'PC1'), null, 'copia antigua sin equipo')
  assert.ok(pickNewer(local, b(9_000_000, 'PC2'), 'PC1'))
  assert.equal(pickNewer(local, b(1_030_000, 'PC2'), 'PC1'), null, 'dentro del margen')
  assert.equal(pickNewer(local, b(500_000, 'PC2'), 'PC1'), null, 'más vieja que la de aquí')
  assert.equal(pickNewer(local, b(9_000_000, 'PC2', 'aqui'), 'PC1'), null, 'la misma partida')
  assert.ok(pickNewer(null, b(1, 'PC2'), 'PC1'), 'sin partida aquí')
})

async function eden(root: string, text: string) {
  const dir = join(root, 'nand', 'user', 'save', '0000000000000000', 'USER1', ID)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'save.dat'), text)
  return dir
}

test('dos PCs comparten copias en la carpeta de la nube', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'okio-cloud-'))
  const cloud = cloudSavesRoot(join(tmp, 'OneDrive'))
  const pc1 = join(tmp, 'pc1')
  const pc2 = join(tmp, 'pc2')
  await eden(pc1, 'partida del PC1')
  await eden(pc2, 'vieja')
  const old = await saveState(pc2, ID)
  assert.ok(old)

  // PC1 cierra el juego más tarde: su copia lleva su nombre.
  const later = old.newest + 3_600_000
  const b1 = await backupSave(pc1, cloud, ID, 'auto', later, 'PC1')
  assert.equal(b1?.device, 'PC1')

  // En PC2, la última de la nube es de PC1 y más nueva: se ofrece y se restaura.
  const latest = (await listBackups(cloud, ID))[0]
  const offer = pickNewer(old, latest, 'PC2')
  assert.equal(offer?.id, b1!.id)
  await hydrate(join(cloud, ID, offer!.id))
  await restoreBackup(pc2, cloud, ID, offer!.id, later + 1000, 'PC2')
  const restored = await readFile(join(pc2, 'nand', 'user', 'save', '0000000000000000', 'USER1', ID, 'save.dat'), 'utf8')
  assert.equal(restored, 'partida del PC1')

  // La partida que había en PC2 quedó como copia "restore" de PC2, y ya no se vuelve a ofrecer.
  const list = await listBackups(cloud, ID)
  assert.equal(list[0].reason, 'restore')
  assert.equal(list[0].device, 'PC2')
  assert.equal(pickNewer(await saveState(pc2, ID), latestShared(list), 'PC2'), null)
  // Esa copia "restore" guarda la partida vieja de PC2: a PC1 no se le ofrece.
  assert.equal(latestShared(list)?.id, b1!.id)
  assert.equal(pickNewer(await saveState(pc1, ID), latestShared(list), 'PC1'), null)
})

test('listBackups ignora copias en conflicto y a medio subir', async () => {
  const root = await mkdtemp(join(tmpdir(), 'okio-cloud-'))
  const ok = join(root, ID, '20261221-105149123-auto')
  await mkdir(ok, { recursive: true })
  await writeFile(join(ok, 'meta.json'), JSON.stringify({ createdAt: 5, size: 1, reason: 'auto', device: 'PC2' }))
  const conflict = join(root, ID, '20261221-105149123-auto (1)')
  await mkdir(conflict, { recursive: true })
  await writeFile(join(conflict, 'meta.json'), JSON.stringify({ createdAt: 9, size: 1, reason: 'auto' }))
  await mkdir(join(root, ID, '20261221-105150000-manual'), { recursive: true }) // sin meta.json todavía
  const list = await listBackups(root, ID)
  assert.deepEqual(list.map((b) => [b.id, b.device]), [['20261221-105149123-auto', 'PC2']])
})

test('hydrate lee toda la copia y falla si no existe', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'okio-cloud-'))
  await writeFile(join(dir, 'a'), 'x')
  await hydrate(dir, 5_000)
  await assert.rejects(hydrate(join(dir, 'no-existe'), 5_000))
})
