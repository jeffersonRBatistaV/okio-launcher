import { locale, t } from '../../shared/i18n.ts'
import { useEffect, useRef, useState } from 'react'
import type { AddonInfo, AddonMeta, CatalogItem, CatalogQuery, CatalogSort } from '../../shared/types.ts'
import { EmptyState, ICONS, SkeletonGrid } from './components.tsx'
import { MetaCard, ItemCard } from './rows.tsx'
import { api } from './util.ts'

const PAGE = 120

export type DiscoverTab = { kind: 'switch' } | { kind: 'addon'; source: string; catalogId: string }

function tabId(t: DiscoverTab): string {
  return t.kind === 'switch' ? 'switch' : `${t.source}|${t.catalogId}`
}

/* Filtros de Switch que sobreviven al ir y volver de una ficha. */
type Filters = Required<Pick<CatalogQuery, 'search' | 'genre' | 'sort' | 'wishlistOnly' | 'minPlayers' | 'year' | 'hideOwned' | 'publisher'>>
const DEFAULTS: Filters = { search: '', genre: null, sort: 'recent', wishlistOnly: false, minPlayers: null, year: null, hideOwned: false, publisher: null }
let saved: Filters = { ...DEFAULTS }

/** Aplica una consulta (p. ej. desde "Ver todo" en Inicio) como filtros iniciales. */
export function presetDiscover(q: CatalogQuery): void {
  saved = { ...DEFAULTS, ...Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined)) } as Filters
}

export function Discover({
  tab,
  setTab,
  onOpenTitle,
  onOpenAddon,
  libraryVersion
}: {
  tab: DiscoverTab
  setTab: (t: DiscoverTab) => void
  onOpenTitle: (titleId: string) => void
  onOpenAddon: (source: string, meta: AddonMeta) => void
  libraryVersion: number
}) {
  const [addons, setAddons] = useState<AddonInfo[]>([])
  useEffect(() => {
    api.listAddons().then(setAddons)
  }, [])

  const tabs: { tab: DiscoverTab; label: string }[] = [
    { tab: { kind: 'switch' }, label: 'Nintendo Switch' },
    ...addons.flatMap((a) =>
      a.manifest && a.manifest.resources.includes('catalog')
        ? a.manifest.catalogs.map((c) => ({
            tab: { kind: 'addon', source: a.source, catalogId: c.id } as DiscoverTab,
            label: c.name
          }))
        : []
    )
  ]

  return (
    <>
      <header className="topbar">
        <h1>{t('Descubrir')}</h1>
      </header>
      <div className="tabs" role="tablist">
        {tabs.map((t) => (
          <button
            key={tabId(t.tab)}
            role="tab"
            aria-selected={tabId(t.tab) === tabId(tab)}
            className={`chip ${tabId(t.tab) === tabId(tab) ? 'active' : ''}`}
            onClick={() => setTab(t.tab)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab.kind === 'switch' ? (
        <SwitchDiscover onOpen={onOpenTitle} libraryVersion={libraryVersion} />
      ) : (
        <AddonCatalog key={tabId(tab)} source={tab.source} catalogId={tab.catalogId} onOpen={onOpenAddon} />
      )}
    </>
  )
}

function SwitchDiscover({ onOpen, libraryVersion }: { onOpen: (titleId: string) => void; libraryVersion: number }) {
  const [f, setF] = useState<Filters>(saved)
  const [genres, setGenres] = useState<string[]>([])
  const [years, setYears] = useState<number[]>([])
  const [items, setItems] = useState<CatalogItem[]>([])
  const [total, setTotal] = useState(0)
  const reqId = useRef(0)
  saved = f
  const set = (patch: Partial<Filters>) => setF((prev) => ({ ...prev, ...patch }))
  const active = Object.entries(f).some(([k, v]) => k !== 'sort' && v !== DEFAULTS[k as keyof Filters])

  useEffect(() => {
    api.catalogGenres().then(setGenres)
    api.catalogYears().then(setYears)
  }, [libraryVersion])

  useEffect(() => {
    const id = ++reqId.current
    const t = setTimeout(async () => {
      const page = await api.catalogQuery({ ...f, offset: 0, limit: PAGE })
      if (id !== reqId.current) return
      setItems(page.items)
      setTotal(page.total)
    }, 150)
    return () => clearTimeout(t)
  }, [f, libraryVersion])

  async function more() {
    const page = await api.catalogQuery({ ...f, offset: items.length, limit: PAGE })
    setItems((prev) => [...prev, ...page.items])
  }

  return (
    <>
      <div className="filters">
        <input
          className="search"
          placeholder={t('Buscar juego o editora…')}
          value={f.search}
          onChange={(e) => set({ search: e.target.value })}
        />
        <select className="select" value={f.sort} onChange={(e) => set({ sort: e.target.value as CatalogSort })}>
          <option value="recent">{t('Más recientes')}</option>
          <option value="bestsellers">{t('Más vendidos')}</option>
          <option value="upcoming">{t('Próximos lanzamientos')}</option>
          <option value="name">A–Z</option>
          <option value="size">{t('Más grandes')}</option>
        </select>
        <select className="select" value={f.genre ?? ''} onChange={(e) => set({ genre: e.target.value || null })}>
          <option value="">{t('Todos los géneros')}</option>
          {genres.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
        <select className="select" value={f.year ?? ''} onChange={(e) => set({ year: e.target.value ? Number(e.target.value) : null })}>
          <option value="">{t('Cualquier año')}</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <select
          className="select"
          value={f.minPlayers ?? ''}
          onChange={(e) => set({ minPlayers: e.target.value ? Number(e.target.value) : null })}
        >
          <option value="">{t('Cualquier nº de jugadores')}</option>
          <option value="2">{t('Multijugador (2+)')}</option>
          <option value="4">{t('Fiesta (4+)')}</option>
        </select>
        <button className={`chip ${f.wishlistOnly ? 'active' : ''}`} onClick={() => set({ wishlistOnly: !f.wishlistOnly })}>
          {t('♥ Lista de deseos')}
        </button>
        <button className={`chip ${f.hideOwned ? 'active' : ''}`} onClick={() => set({ hideOwned: !f.hideOwned })}>
          {t('Ocultar los que tengo')}
        </button>
        {f.publisher && (
          <button className="chip active" onClick={() => set({ publisher: null })} title={t('Quitar')}>
            {f.publisher} ✕
          </button>
        )}
        {active && (
          <button className="link" onClick={() => setF({ ...DEFAULTS, sort: f.sort })}>
            {t('Quitar filtros')}
          </button>
        )}
        <span className="count">
          {total.toLocaleString(locale())} {t('juegos')}
          {f.sort === 'bestsellers' && (
            <>
              {`${t(', ventas según')} `}
              <a href="https://en.wikipedia.org/wiki/List_of_best-selling_Nintendo_Switch_video_games" target="_blank" rel="noreferrer">
                Wikipedia
              </a>
            </>
          )}
        </span>
      </div>

      {items.length === 0 ? (
        f.wishlistOnly ? (
          <EmptyState icon={ICONS.heart} title={t('Tu lista de deseos está vacía')}>
            {t('Pulsa «Lista de deseos» en la ficha de un juego para seguirlo aquí y en el Calendario.')}
          </EmptyState>
        ) : total === 0 && !active && !f.search ? (
          <EmptyState icon={ICONS.games} title={t('El catálogo está vacío')}>
            {t('Pulsa «Actualizar catálogo» en Ajustes para descargarlo.')}
          </EmptyState>
        ) : (
          <EmptyState icon={ICONS.search} title={t('Nada coincide')}>
            {t('Prueba a quitar algún filtro.')}
          </EmptyState>
        )
      ) : (
        <section className="grid">
          {items.map((it) => (
            <ItemCard key={it.titleId} item={it} onOpen={() => onOpen(it.titleId)} />
          ))}
        </section>
      )}
      {items.length < total && (
        <div className="more">
          <button className="ghost" onClick={more}>
            {t('Cargar más (')}{(total - items.length).toLocaleString(locale())} {t('restantes)')}
          </button>
        </div>
      )}
    </>
  )
}

function AddonCatalog({
  source,
  catalogId,
  onOpen
}: {
  source: string
  catalogId: string
  onOpen: (source: string, meta: AddonMeta) => void
}) {
  const [search, setSearch] = useState('')
  const [items, setItems] = useState<AddonMeta[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [shown, setShown] = useState(PAGE)

  useEffect(() => {
    let live = true
    const t = setTimeout(async () => {
      try {
        const metas = await api.addonCatalog(source, catalogId, search || undefined)
        if (live) {
          setItems(metas)
          setError(null)
          setShown(PAGE)
        }
      } catch (err) {
        if (live) setError(String(err))
      }
    }, 250)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [source, catalogId, search])

  return (
    <>
      <div className="filters">
        <input className="search" placeholder={t('Buscar…')} value={search} onChange={(e) => setSearch(e.target.value)} />
        {items && <span className="count">{items.length} {t('elementos')}</span>}
      </div>
      {error ? (
        <p className="empty error">{t('No se pudo cargar el catálogo del addon:')} {error}</p>
      ) : !items ? (
        <SkeletonGrid />
      ) : items.length === 0 ? (
        <EmptyState icon={ICONS.search} title={t('Nada por aquí')}>
          {t('Este catálogo no tiene nada que coincida con tu búsqueda.')}
        </EmptyState>
      ) : (
        <section className="grid">
          {items.slice(0, shown).map((m) => (
            <MetaCard key={m.id} meta={m} onOpen={() => onOpen(source, m)} />
          ))}
        </section>
      )}
      {items && shown < items.length && (
        <div className="more">
          <button className="ghost" onClick={() => setShown((n) => n + PAGE)}>
            {t('Cargar más')}
          </button>
        </div>
      )}
    </>
  )
}
