import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * La app se llamaba Zipert y ahora se llama Okio. La primera vez que arranca con el nombre nuevo,
 * mueve las carpetas de datos a su nombre nuevo y corrige las rutas guardadas dentro de los JSON.
 * Si una carpeta no se puede mover (por ejemplo, Eden está abierto desde ella), se deja donde está
 * y sus rutas no se tocan, así que todo sigue funcionando desde el sitio antiguo.
 */
export interface FolderMove {
  from: string
  to: string
}

/** Cambia en un texto JSON las rutas que empiezan por "from" para que empiecen por "to". */
export function rewriteJsonPaths(json: string, moves: FolderMove[]): string {
  let out = json
  for (const { from, to } of moves) {
    // En JSON las barras invertidas van escapadas: C:\\Users\\x\\Zipert
    const esc = (p: string) => JSON.stringify(p).slice(1, -1)
    out = out.split(esc(from) + '\\\\').join(esc(to) + '\\\\')
    out = out.split(esc(from) + '"').join(esc(to) + '"')
  }
  return out
}

/** Mueve las carpetas que existan y cuyo destino aún no exista. Devuelve las que se movieron. */
export function moveFolders(moves: FolderMove[]): FolderMove[] {
  const done: FolderMove[] = []
  for (const m of moves) {
    if (!existsSync(m.from) || existsSync(m.to)) continue
    try {
      renameSync(m.from, m.to)
      done.push(m)
    } catch {
      // En uso o sin permiso: se queda donde está.
    }
  }
  return done
}

/** Renombra un fichero si el nuevo no existe todavía. */
export function renameFile(from: string, to: string): void {
  if (!existsSync(from) || existsSync(to)) return
  try {
    renameSync(from, to)
  } catch {
    // Se queda con el nombre viejo; el código nuevo empezará uno vacío.
  }
}

export function rewriteFile(path: string, moves: FolderMove[]): void {
  if (!moves.length || !existsSync(path)) return
  try {
    const before = readFileSync(path, 'utf8')
    const after = rewriteJsonPaths(before, moves)
    if (after !== before) writeFileSync(path, after)
  } catch {
    // Fichero ilegible: se deja como está.
  }
}

/**
 * La carpeta que hay que usar: la nueva, salvo que la vieja siga ahí sin la nueva
 * (no se pudo mover porque estaba en uso). Así nunca se empieza de cero por un traslado fallido.
 */
export function dirToUse(oldDir: string, newDir: string): string {
  return existsSync(oldDir) && !existsSync(newDir) ? oldDir : newDir
}

/** Traslado completo de Zipert a Okio. dirs: carpetas base de Windows. */
export function migrateFromZipert(dirs: { appData: string; home: string; localAppData: string }): FolderMove[] {
  const moves = moveFolders([
    { from: join(dirs.appData, 'zipert'), to: join(dirs.appData, 'Okio') },
    { from: join(dirs.home, 'Zipert'), to: join(dirs.home, 'Okio') },
    { from: join(dirs.localAppData, 'Zipert'), to: join(dirs.localAppData, 'Okio') }
  ])
  const downloads = join(dirs.home, 'Okio')
  renameFile(join(downloads, 'zipert-installed.json'), join(downloads, 'okio-installed.json'))
  renameFile(join(downloads, 'zipert-queue.json'), join(downloads, 'okio-queue.json'))
  for (const f of [
    join(dirs.appData, 'Okio', 'settings.json'),
    join(downloads, 'okio-installed.json'),
    join(downloads, 'okio-queue.json')
  ]) {
    rewriteFile(f, moves)
  }
  return moves
}
