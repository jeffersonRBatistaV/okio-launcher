import type { ContentKind } from '../shared/types.ts'

const HEX16 = /^[0-9A-F]{16}$/

export function normalizeTitleId(id: string): string | null {
  const up = id.trim().toUpperCase()
  return HEX16.test(up) ? up : null
}

/**
 * Convención de Switch:
 *   base   = ...X000  (13 bits bajos a 0)
 *   update = base | 0x800
 *   DLC    = base + 0x1000 + n (n >= 1)
 */
export function classify(titleId: string): { kind: ContentKind; baseId: string } {
  const v = BigInt('0x' + titleId)
  const low = v & 0x1fffn
  const base = v & ~0x1fffn
  const baseId = base.toString(16).toUpperCase().padStart(16, '0')
  if (low === 0n) return { kind: 'base', baseId }
  if (low === 0x800n) return { kind: 'update', baseId }
  return { kind: 'dlc', baseId }
}

export function isBaseId(titleId: string): boolean {
  return classify(titleId).kind === 'base'
}
