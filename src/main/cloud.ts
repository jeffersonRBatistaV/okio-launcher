import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { t } from '../shared/i18n.ts'
import type { CloudFolder, CloudOffer, SaveBackup } from '../shared/types.ts'

/*
 * Partidas en la nube: Okio deja sus copias en la carpeta que ya sincroniza OneDrive o
 * Google Drive para escritorio, y el cliente de cada nube las sube y las baja.
 * No hay inicio de sesión ni API: solo carpetas. La partida de Eden nunca vive en la nube
 * (Eden escribe mientras juegas); se copia allí con Eden cerrado.
 */

/** Carpeta, dentro de la nube, donde van las copias. */
export function cloudSavesRoot(base: string): string {
  return join(base, 'Okio', 'saves')
}

/**
 * Nubes instaladas en este PC.
 * OneDrive pone su carpeta en variables de entorno; Google Drive monta una unidad
 * (G: por defecto) con «My Drive» o «Mi unidad» dentro.
 */
export function detectClouds(env: Record<string, string | undefined>, exists: (path: string) => boolean): CloudFolder[] {
  const out: CloudFolder[] = []
  const seen = new Set<string>()
  const add = (f: CloudFolder) => {
    const key = f.path.toLowerCase().replace(/[\\/]+$/, '')
    if (seen.has(key) || !exists(f.path)) return
    seen.add(key)
    out.push(f)
  }
  for (const [name, label] of [
    ['OneDriveConsumer', 'OneDrive'],
    ['OneDriveCommercial', t('OneDrive (trabajo o escuela)')],
    ['OneDrive', 'OneDrive']
  ] as const) {
    const path = env[name]
    if (path) add({ provider: 'onedrive', label, path })
  }
  // G: primero (la de por defecto), luego el resto de letras.
  const letters = ['G', ...'DEFHIJKLMNOPQRSTUVWXYZ'.split('')]
  for (const l of letters) {
    for (const dir of ['My Drive', 'Mi unidad']) add({ provider: 'gdrive', label: 'Google Drive', path: `${l}:\\${dir}` })
  }
  return out
}

/**
 * Si conviene ofrecer la copia de la nube antes de jugar: es de otro PC, es más nueva
 * que la partida de aquí y no es la misma partida. Sin partida aquí, se ofrece siempre.
 * El margen evita avisos por relojes casi iguales entre equipos.
 */
export function pickNewer(
  local: { newest: number; fingerprint: string } | null,
  latest: SaveBackup | null,
  device: string,
  marginMs = 60_000
): SaveBackup | null {
  if (!latest?.device || latest.device === device) return null
  if (!local) return latest
  if (latest.fingerprint && latest.fingerprint === local.fingerprint) return null
  return latest.createdAt > local.newest + marginMs ? latest : null
}

/**
 * La copia de la nube que representa la partida más reciente de algún PC. Las de tipo
 * «restore» no cuentan: guardan la partida que había antes de restaurar otra (la vieja).
 */
export function latestShared(backups: SaveBackup[]): SaveBackup | null {
  return backups.filter((b) => b.reason !== 'restore').sort((a, b) => b.createdAt - a.createdAt)[0] ?? null
}

export function offerOf(titleId: string, name: string, b: SaveBackup): CloudOffer {
  return { titleId, name, backupId: b.id, device: b.device ?? '?', createdAt: b.createdAt }
}

/**
 * Lee todos los ficheros de una copia para que OneDrive («Archivos a petición») o Google Drive
 * los bajen antes de restaurar. Solo lee: si se pasa del tiempo, no ha tocado nada.
 */
export async function hydrate(dir: string, timeoutMs = 60_000): Promise<void> {
  const readAll = async (d: string): Promise<void> => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      const full = join(d, e.name)
      if (e.isDirectory()) await readAll(full)
      else if (e.isFile()) await readFile(full)
    }
  }
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), timeoutMs)
  })
  try {
    await Promise.race([readAll(dir), late])
  } finally {
    clearTimeout(timer)
  }
}
