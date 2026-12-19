import { getLang } from '../shared/i18n.ts'
import type { Price } from '../shared/types.ts'

/**
 * Precio de la eShop americana por nsuId. Endpoint público y no documentado
 * de Nintendo: si cambia, la ficha simplemente no muestra precio.
 */
const cache = new Map<number, { at: number; price: Price | null }>()
const TTL = 6 * 60 * 60 * 1000

export function parsePrice(entry: any): Price | null {
  if (!entry) return null
  return {
    regular: entry.regular_price?.amount ?? null,
    sale: entry.discount_price?.amount ?? null,
    saleEnds: entry.discount_price?.end_datetime ?? null,
    status: String(entry.sales_status ?? 'unknown')
  }
}

export async function getPrice(nsuId: number): Promise<Price | null> {
  if (!Number.isSafeInteger(nsuId) || nsuId <= 0) return null
  const hit = cache.get(nsuId)
  if (hit && Date.now() - hit.at < TTL) return hit.price
  try {
    const url = `https://api.ec.nintendo.com/v1/price?country=US&lang=${getLang()}&ids=${nsuId}`
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) })
    if (!res.ok) return null
    const data = await res.json()
    const price = parsePrice(data?.prices?.[0])
    cache.set(nsuId, { at: Date.now(), price })
    return price
  } catch {
    return null
  }
}

/** Varios precios a la vez (lotes de 50 ids por petición). Devuelve solo los que consigue. */
export async function getPrices(nsuIds: number[]): Promise<Map<number, Price>> {
  const out = new Map<number, Price>()
  const missing: number[] = []
  for (const id of new Set(nsuIds.filter((n) => Number.isSafeInteger(n) && n > 0))) {
    const hit = cache.get(id)
    if (hit && Date.now() - hit.at < TTL) {
      if (hit.price) out.set(id, hit.price)
    } else missing.push(id)
  }
  for (let i = 0; i < missing.length; i += 50) {
    const chunk = missing.slice(i, i + 50)
    try {
      const url = `https://api.ec.nintendo.com/v1/price?country=US&lang=${getLang()}&ids=${chunk.join(',')}`
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) })
      if (!res.ok) continue
      const data = await res.json()
      for (const entry of data?.prices ?? []) {
        const price = parsePrice(entry)
        const id = Number(entry?.title_id)
        cache.set(id, { at: Date.now(), price })
        if (price) out.set(id, price)
      }
    } catch {
      // sin red o endpoint caído: la fila de ofertas simplemente sale vacía
    }
  }
  return out
}
