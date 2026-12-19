/** Utilidades para enlaces magnet e info hashes de BitTorrent. */

const HEX_HASH = /^[0-9a-fA-F]{40}$/
const BASE32_HASH = /^[A-Z2-7]{32}$/i
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/** Trackers públicos que se usan si el addon o el magnet no traen ninguno. */
export const DEFAULT_TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.demonii.com:1337/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://exodus.desync.com:6969/announce',
  'udp://tracker.openbittorrent.com:6969/announce',
  'udp://open.stealth.si:80/announce',
  'https://tracker.torrent.eu.org:443/announce'
]

export function hexToBytes(hex: string): Buffer {
  return Buffer.from(hex, 'hex')
}

function base32ToHex(input: string): string | null {
  const clean = input.toUpperCase().replace(/=+$/, '')
  let bits = 0
  let value = 0
  const bytes: number[] = []
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch)
    if (idx < 0) return null
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return bytes.length === 20 ? Buffer.from(bytes).toString('hex') : null
}

/** Acepta un info hash en hexadecimal (40) o base32 (32) y lo devuelve en hex minúscula. */
export function normalizeInfoHash(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim()
  if (HEX_HASH.test(s)) return s.toLowerCase()
  if (BASE32_HASH.test(s)) return base32ToHex(s)
  return null
}

/** Normaliza una URL de tracker (quita el prefijo "tracker:" de Torrentio). */
export function normalizeTracker(v: unknown): string | null {
  if (typeof v !== 'string') return null
  let s = v.trim()
  if (s.toLowerCase().startsWith('tracker:')) s = s.slice(8).trim()
  if (!/^(https?|udp):\/\//i.test(s)) return null
  try {
    const u = new URL(s)
    if (!u.hostname) return null
    return u.toString()
  } catch {
    return null
  }
}

/** Limpia, normaliza y deduplica una lista de trackers. */
export function cleanTrackers(list: unknown[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of list) {
    const t = normalizeTracker(item)
    if (!t) continue
    const key = t.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(t)
  }
  return out
}

export interface MagnetInfo {
  infoHash: string
  name?: string
  trackers: string[]
}

/** Parsea un enlace magnet. Devuelve null si no tiene un info hash btih válido. */
export function parseMagnet(uri: string): MagnetInfo | null {
  if (typeof uri !== 'string') return null
  const trimmed = uri.trim()
  if (!/^magnet:\?/i.test(trimmed)) return null
  const query = trimmed.slice(trimmed.indexOf('?') + 1)
  let infoHash: string | null = null
  let name: string | undefined
  const trackers: string[] = []
  for (const part of query.split('&')) {
    if (!part) continue
    const eq = part.indexOf('=')
    const rawKey = eq < 0 ? part : part.slice(0, eq)
    const rawVal = eq < 0 ? '' : part.slice(eq + 1)
    let key: string
    let val: string
    try {
      key = decodeURIComponent(rawKey.replace(/\+/g, ' ')).toLowerCase()
      val = decodeURIComponent(rawVal.replace(/\+/g, ' '))
    } catch {
      continue
    }
    if (key === 'xt') {
      const m = val.match(/^urn:btih:(.+)$/i)
      if (m) infoHash ??= normalizeInfoHash(m[1])
    } else if (key === 'dn') {
      name ??= val.trim() || undefined
    } else if (key === 'tr') {
      trackers.push(val)
    }
  }
  if (!infoHash) return null
  return { infoHash, name, trackers: cleanTrackers(trackers) }
}
