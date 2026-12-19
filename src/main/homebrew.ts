import { t } from '../shared/i18n.ts'
import { searchMatcher } from '../shared/search.ts'
import type { AddonManifest, AddonMeta, AddonSource } from '../shared/types.ts'
import type { AddonClient } from './addons.ts'

/**
 * Addon integrado: homebrew libre del repositorio público de fortheusers
 * (la "Homebrew App Store" de Switch). Solo software homebrew con su licencia.
 */
const CDN = 'https://switch.cdn.fortheusers.org'
const CACHE_MS = 24 * 60 * 60 * 1000

interface Package {
  name: string
  title?: string
  author?: string
  category?: string
  description?: string
  details?: string
  license?: string
  version?: string
  updated?: string
  binary?: string
  filesize?: number
  screens?: number
}

const CATEGORY_NAMES: Record<string, string> = {
  game: 'Juegos homebrew',
  emu: 'Emuladores homebrew',
  concept: 'Demos y curiosidades'
}

/**
 * Categorías del repositorio que van a cada catálogo. Las demos, curiosidades y clásicos sueltos
 * («legacy», «_misc»…) se juntan en uno. Las herramientas («tool», «advanced») y los temas quedan
 * fuera: son para la consola de verdad (volcados, módulos del sistema…) y en Eden no sirven.
 */
const CATALOG_OF: Record<string, string> = {
  game: 'game',
  emu: 'emu',
  concept: 'concept',
  demo: 'concept',
  legacy: 'concept',
  misc: 'concept',
  _misc: 'concept',
  'n/a': 'concept'
}

/** Catálogo de un paquete, o undefined si no se muestra. Exportada para las pruebas. */
export function catalogOf(category: string | undefined): string | undefined {
  return category ? CATALOG_OF[category] : undefined
}

function toIsoDate(dmy: string | undefined): string | undefined {
  const m = dmy?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  return m ? `${m[3]}-${m[2]}-${m[1]}` : undefined
}

export function packageToMeta(p: Package): AddonMeta {
  const screens = Math.max(0, Math.min(p.screens ?? 0, 5))
  return {
    id: p.name,
    name: p.title || p.name,
    poster: `${CDN}/packages/${encodeURIComponent(p.name)}/icon.png`,
    background: `${CDN}/packages/${encodeURIComponent(p.name)}/screen.png`,
    description: (p.details || p.description || '').replace(/\\n/g, '\n'),
    author: p.author,
    genres: catalogOf(p.category) ? [t(CATEGORY_NAMES[catalogOf(p.category)!])] : undefined,
    releaseDate: toIsoDate(p.updated),
    screenshots: [
      `${CDN}/packages/${encodeURIComponent(p.name)}/screen.png`,
      ...Array.from({ length: screens }, (_, i) => `${CDN}/packages/${encodeURIComponent(p.name)}/screen${i + 1}.png`)
    ],
    license: p.license,
    version: p.version
  }
}

export class HomebrewAddon implements AddonClient {
  readonly source = 'builtin:homebrew'
  readonly builtin = true
  private packages: Package[] = []
  private loadedAt = 0

  async manifest(): Promise<AddonManifest> {
    return {
      id: 'builtin.homebrew',
      name: 'Homebrew (fortheusers)',
      version: '1.1.0',
      description: t('Juegos homebrew libres de la Homebrew App Store de Switch. Se ejecutan en Eden como .nro.'),
      logo: undefined,
      resources: ['catalog', 'meta', 'source'],
      catalogs: Object.entries(CATEGORY_NAMES).map(([id, name]) => ({ id, name: t(name) })),
      idPrefixes: []
    }
  }

  private async load(): Promise<Package[]> {
    if (this.packages.length && Date.now() - this.loadedAt < CACHE_MS) return this.packages
    const res = await fetch(`${CDN}/repo.json`, { signal: AbortSignal.timeout(20_000) })
    if (!res.ok) throw new Error(t('HTTP {0} al cargar el repositorio de homebrew', res.status))
    const data = await res.json()
    this.packages = (Array.isArray(data?.packages) ? data.packages : []).filter(
      (p: Package) => p?.name && p.binary?.toLowerCase().endsWith('.nro')
    )
    this.loadedAt = Date.now()
    return this.packages
  }

  async catalog(catalogId: string, search?: string): Promise<AddonMeta[]> {
    const matches = searchMatcher(search ?? '')
    return (await this.load())
      .filter((p) => catalogOf(p.category) === catalogId)
      .filter((p) => matches(`${p.title} ${p.name} ${p.author}`))
      .sort((a, b) => (toIsoDate(b.updated) ?? '').localeCompare(toIsoDate(a.updated) ?? ''))
      .map(packageToMeta)
  }

  async meta(id: string): Promise<AddonMeta | null> {
    const p = (await this.load()).find((x) => x.name === id)
    return p ? packageToMeta(p) : null
  }

  async sources(id: string): Promise<AddonSource[]> {
    const p = (await this.load()).find((x) => x.name === id)
    if (!p?.binary) return []
    const nro = p.binary.split('/').pop()!
    return [
      {
        name: t('Versión {0} de fortheusers', p.version ?? '?'),
        url: `${CDN}/zips/${encodeURIComponent(p.name)}.zip`,
        fileName: nro,
        size: p.filesize ? p.filesize * 1024 : undefined,
        extract: p.binary.replace(/^\/+/, '')
      }
    ]
  }
}
