import { copyFile, readFile, rename, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'

/**
 * En modo móvil Sunshine crea un mando virtual (Xbox 360) con otro GUID que el mando físico
 * que el usuario tenga enlazado a Eden, así que Eden ignora sus botones. Quitar el `guid:`
 * de las asignaciones SDL de los jugadores conectados hace que Eden use el mando que haya
 * en ese puerto con el mapeo estándar de SDL (vale para el físico y para el virtual).
 */
export function relaxSdlGuids(ini: string): { text: string; changed: boolean } {
  const eol = ini.includes('\r\n') ? '\r\n' : '\n'
  const lines = ini.split(/\r?\n/)
  const connected = new Set<string>()
  for (const line of lines) {
    const m = line.match(/^player_(\d+)_connected=true\s*$/)
    if (m) connected.add(m[1])
  }
  if (connected.size === 0) connected.add('0')
  let changed = false
  const out = lines.map((line) => {
    const m = line.match(/^(player_(\d+)_[^=]+)=("?)(.*?)(\3)$/)
    if (!m) return line
    const [, key, idx, quote, value] = m
    if (!connected.has(idx)) return line
    if (!value.includes('engine:sdl') || !value.includes('guid:')) return line
    const next = value.replace(/guid:[0-9a-fA-F]+,/g, '').replace(/,guid:[0-9a-fA-F]+/g, '')
    if (next === value) return line
    changed = true
    return `${key}=${quote}${next}${quote}`
  })
  return { text: out.join(eol), changed }
}

/** Aplica la relajación a qt-config.ini de Eden si hace falta (copia la primera vez a .okio.bak). */
export async function relaxEdenInput(cfgPath: string): Promise<boolean> {
  try {
    const ini = await readFile(cfgPath, 'utf8')
    const { text, changed } = relaxSdlGuids(ini)
    if (!changed) return false
    const bak = `${cfgPath}.okio.bak`
    if (!existsSync(bak)) await copyFile(cfgPath, bak)
    const tmp = `${cfgPath}.okio.tmp`
    await writeFile(tmp, text, 'utf8')
    await rename(tmp, cfgPath)
    return true
  } catch {
    return false
  }
}
