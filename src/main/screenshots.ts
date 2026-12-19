import { readdir, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'

/*
 * Capturas que hace Eden (botón de captura o F12): <carpeta>/<TitleID>_<fecha>.png.
 * La carpeta sale de qt-config.ini (Screenshots\screenshot_path) o, si no está, <datos de Eden>/screenshots.
 */

export function screenshotDirFromIni(ini: string, dataRoot: string): string {
  const m = ini.match(/^Screenshots\\screenshot_path=(.+)$/m)
  const path = m?.[1].trim().replace(/^"|"$/g, '')
  return path ? path.replace(/\//g, '\\') : join(dataRoot, 'screenshots')
}

/** ¿Es una captura de este juego? (el nombre empieza por su Title ID). */
export function isShotOf(fileName: string, titleId: string): boolean {
  return fileName.toUpperCase().startsWith(`${titleId.toUpperCase()}_`) && /\.(png|jpe?g)$/i.test(fileName)
}

/** Capturas de un juego, la más reciente primero (solo nombres de fichero). */
export async function listShots(dir: string, titleId: string): Promise<{ file: string; mtime: number }[]> {
  let names: string[] = []
  try {
    names = await readdir(dir)
  } catch {
    return []
  }
  const out: { file: string; mtime: number }[] = []
  for (const n of names.filter((n) => isShotOf(n, titleId))) {
    try {
      out.push({ file: n, mtime: (await stat(join(dir, n))).mtimeMs })
    } catch {
      // borrada mientras se listaba
    }
  }
  return out.sort((a, b) => b.mtime - a.mtime)
}

/** Un nombre de fichero sin carpetas ni trucos ("..", rutas absolutas). */
export function safeFileName(name: string): string | null {
  const b = basename(name.replace(/\\/g, '/'))
  return b && b === name && !b.startsWith('.') && /^[\w .()\-\[\]]+$/.test(b) ? b : null
}
