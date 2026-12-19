import { open } from 'node:fs/promises'
import { normalizeTitleId } from './titleid.ts'

export const GAME_EXTENSIONS = ['.nsp', '.nsz', '.xci', '.xcz']

/**
 * Lee la cabecera PFS0 de un NSP/NSZ y devuelve el Title ID a partir del
 * nombre del ticket (<rightsId>.tik; los 16 primeros hex son el Title ID).
 * No descifra nada. Devuelve null si no es PFS0 o no hay ticket.
 */
export async function titleIdFromPfs0(path: string): Promise<string | null> {
  const fh = await open(path, 'r')
  try {
    const head = Buffer.alloc(16)
    const { bytesRead } = await fh.read(head, 0, 16, 0)
    if (bytesRead < 16 || head.toString('ascii', 0, 4) !== 'PFS0') return null
    const count = head.readUInt32LE(4)
    const strSize = head.readUInt32LE(8)
    if (count === 0 || count > 1000 || strSize > 1 << 20) return null
    const strOffset = 16 + count * 24
    const table = Buffer.alloc(strSize)
    await fh.read(table, 0, strSize, strOffset)
    const names = table.toString('utf8').split('\0').filter(Boolean)
    const tik = names.find((n) => n.toLowerCase().endsWith('.tik'))
    return tik ? normalizeTitleId(tik.slice(0, 16)) : null
  } finally {
    await fh.close()
  }
}

/** Busca un "[0100XXXXXXXXXXXX]" en el nombre del fichero. */
export function titleIdFromFileName(fileName: string): string | null {
  const m = fileName.match(/\[([0-9A-Fa-f]{16})\]/)
  return m ? normalizeTitleId(m[1]) : null
}

/** Busca un "[v131072]" en el nombre del fichero. */
export function versionFromFileName(fileName: string): number | null {
  const m = fileName.match(/\[v(\d+)\]/i)
  return m ? Number(m[1]) : null
}

export async function identify(path: string, fileName: string): Promise<string | null> {
  const lower = fileName.toLowerCase()
  if (lower.endsWith('.nsp') || lower.endsWith('.nsz')) {
    try {
      const id = await titleIdFromPfs0(path)
      if (id) return id
    } catch {
      // fichero ilegible: probamos con el nombre
    }
  }
  return titleIdFromFileName(fileName)
}
