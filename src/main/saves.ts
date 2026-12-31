import { t } from '../shared/i18n.ts'
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { SaveBackup } from '../shared/types.ts'

/*
 * Copias de seguridad de las partidas guardadas de Eden, por juego.
 * Eden guarda cada partida en nand/user/save/0000000000000000/<usuario>/<TitleID>/.
 * Cada copia es una carpeta <backupRoot>/<TitleID>/<id>/ con una subcarpeta por usuario
 * y un meta.json con la fecha, el motivo, el tamaño y una huella del contenido.
 */

/** Copias automáticas que se conservan por juego (las manuales no se borran solas). */
export const KEEP_AUTO = 10

const TITLE_RE = /^[0-9A-F]{16}$/
/** Nombre que pone backupId: 20261221-105149123-auto. */
const BACKUP_RE = /^\d{8}-\d{9}-(auto|manual|restore)$/

function saveBase(dataRoot: string): string {
  return join(dataRoot, 'nand', 'user', 'save', '0000000000000000')
}

/** Carpetas de partida de un juego, una por usuario de Eden que lo haya jugado. */
export async function saveDirs(dataRoot: string, titleId: string): Promise<{ user: string; dir: string }[]> {
  const id = titleId.toUpperCase()
  if (!TITLE_RE.test(id)) return []
  const base = saveBase(dataRoot)
  let users: string[] = []
  try {
    users = await readdir(base)
  } catch {
    return []
  }
  const out: { user: string; dir: string }[] = []
  for (const user of users) {
    for (const name of [id, id.toLowerCase()]) {
      const dir = join(base, user, name)
      try {
        if ((await stat(dir)).isDirectory()) {
          out.push({ user, dir })
          break
        }
      } catch {
        // este usuario no tiene partida de este juego
      }
    }
  }
  return out
}

/** Tamaño total y fecha más reciente de los ficheros de una carpeta (para saber si cambió). */
async function walk(dir: string): Promise<{ size: number; newest: number; files: number }> {
  let size = 0
  let newest = 0
  let files = 0
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return { size, newest, files }
  }
  for (const e of entries) {
    const full = join(dir, e.name)
    if (e.isDirectory()) {
      const sub = await walk(full)
      size += sub.size
      newest = Math.max(newest, sub.newest)
      files += sub.files
    } else if (e.isFile()) {
      try {
        const s = await stat(full)
        size += s.size
        newest = Math.max(newest, s.mtimeMs)
        files++
      } catch {
        // fichero bloqueado
      }
    }
  }
  return { size, newest, files }
}

/** Nombre de carpeta de una copia: fecha legible y ordenable. */
export function backupId(now: number, reason: SaveBackup['reason']): string {
  const d = new Date(now)
  const p = (n: number, l = 2) => String(n).padStart(l, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${p(d.getMilliseconds(), 3)}-${reason}`
}

export async function listBackups(backupRoot: string, titleId: string): Promise<SaveBackup[]> {
  const id = titleId.toUpperCase()
  if (!TITLE_RE.test(id)) return []
  const dir = join(backupRoot, id)
  let names: string[] = []
  try {
    names = await readdir(dir)
  } catch {
    return []
  }
  const out: SaveBackup[] = []
  for (const name of names) {
    // Las copias en conflicto que crea la nube («… (1)», «…-PC») no tienen un nombre válido.
    if (!BACKUP_RE.test(name)) continue
    try {
      const meta = JSON.parse(await readFile(join(dir, name, 'meta.json'), 'utf8')) as SaveBackup
      if (typeof meta.createdAt !== 'number') continue
      out.push({
        id: name,
        createdAt: meta.createdAt,
        size: meta.size,
        reason: meta.reason,
        fingerprint: meta.fingerprint,
        ...(typeof meta.device === 'string' && meta.device ? { device: meta.device.slice(0, 64) } : {})
      })
    } catch {
      // carpeta a medio copiar o ajena: no cuenta
    }
  }
  return out.sort((a, b) => b.createdAt - a.createdAt)
}

/**
 * Copia la partida de un juego. Si es automática y nada cambió desde la última copia,
 * no hace nada y devuelve null. También devuelve null si el juego no tiene partida.
 */
/** Huella y fecha más reciente de la partida actual de un juego, o null si no tiene. */
export async function saveState(dataRoot: string, titleId: string): Promise<{ size: number; newest: number; fingerprint: string } | null> {
  const dirs = await saveDirs(dataRoot, titleId)
  let size = 0
  let newest = 0
  let files = 0
  for (const d of dirs) {
    const w = await walk(d.dir)
    size += w.size
    newest = Math.max(newest, w.newest)
    files += w.files
  }
  if (!files) return null
  return { size, newest, fingerprint: `${size}:${Math.round(newest)}:${files}` }
}

export async function backupSave(
  dataRoot: string,
  backupRoot: string,
  titleId: string,
  reason: SaveBackup['reason'],
  now = Date.now(),
  device?: string
): Promise<SaveBackup | null> {
  const id = titleId.toUpperCase()
  const dirs = await saveDirs(dataRoot, id)
  const st = dirs.length ? await saveState(dataRoot, id) : null
  if (!st) return null
  const { size, fingerprint } = st
  if (reason === 'auto') {
    const last = (await listBackups(backupRoot, id))[0]
    if (last?.fingerprint === fingerprint) return null
  }
  const name = backupId(now, reason)
  const target = join(backupRoot, id, name)
  await mkdir(target, { recursive: true })
  for (const d of dirs) await cp(d.dir, join(target, d.user), { recursive: true })
  const backup: SaveBackup = { id: name, createdAt: now, size, reason, fingerprint, ...(device ? { device } : {}) }
  // meta.json va al final: una copia a medio subir a la nube no cuenta hasta tenerlo.
  await writeFile(join(target, 'meta.json'), JSON.stringify(backup, null, 2))
  await pruneBackups(backupRoot, id)
  return backup
}

/** Borra las copias automáticas más antiguas por encima de KEEP_AUTO. */
export async function pruneBackups(backupRoot: string, titleId: string, keep = KEEP_AUTO): Promise<number> {
  const id = titleId.toUpperCase()
  const auto = (await listBackups(backupRoot, id)).filter((b) => b.reason !== 'manual')
  const extra = auto.slice(keep)
  for (const b of extra) await rm(join(backupRoot, id, b.id), { recursive: true, force: true })
  return extra.length
}

/**
 * Vuelve a poner una copia como partida actual. Antes copia la partida actual
 * (motivo "restore"), para poder deshacerlo.
 */
export async function restoreBackup(dataRoot: string, backupRoot: string, titleId: string, backup: string, now = Date.now(), device?: string): Promise<void> {
  const id = titleId.toUpperCase()
  if (!TITLE_RE.test(id) || !/^[\w-]+$/.test(backup)) throw new Error(t('Copia no válida'))
  const source = join(backupRoot, id, backup)
  const users = (await readdir(source, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name)
  if (!users.length) throw new Error(t('La copia está vacía'))
  await backupSave(dataRoot, backupRoot, id, 'restore', now, device)
  const base = saveBase(dataRoot)
  for (const user of users) {
    const target = join(base, user, id)
    await rm(target, { recursive: true, force: true })
    await mkdir(join(base, user), { recursive: true })
    await cp(join(source, user), target, { recursive: true })
  }
}

export async function deleteBackup(backupRoot: string, titleId: string, backup: string): Promise<void> {
  const id = titleId.toUpperCase()
  if (!TITLE_RE.test(id) || !/^[\w-]+$/.test(backup)) throw new Error(t('Copia no válida'))
  await rm(join(backupRoot, id, backup), { recursive: true, force: true })
}
