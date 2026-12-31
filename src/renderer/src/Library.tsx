import { t } from '../../shared/i18n.ts'
import { useEffect, useMemo, useState } from 'react'
import { searchMatcher } from '../../shared/search.ts'
import type { CatalogItem, Game, LibraryState } from '../../shared/types.ts'
import { EmptyState, ICONS, SkeletonGrid } from './components.tsx'
import { GameCard, ItemCard } from './rows.tsx'
import { StatsPanel } from './Stats.tsx'
import { StoragePanel } from './Storage.tsx'
import { STATUS_ICON, statusLabel } from './Journal.tsx'
import { GAME_STATUSES, type GameStatus } from '../../shared/journal.ts'
import { gameBytes } from '../../shared/storage.ts'
import { api, formatHours, isHomebrewKey } from './util.ts'

/** Filtros fijos, o una colección: "col:<id>". */
type Filter = 'all' | 'switch' | 'homebrew' | 'played' | 'unplayed' | 'wishlist' | `col:${string}`
type Sort = 'recent' | 'hours' | 'name' | 'added' | 'size'
type WishSort = 'added' | 'released' | 'name'
/** Filtro por estado del diario: 'any' = todos, 'none' = sin estado. */
type StatusFilter = 'any' | 'none' | GameStatus

const FILTERS: { id: Filter; label: string; test: (g: Game) => boolean }[] = [
  { id: 'all', label: t('Todos'), test: () => true },
  { id: 'switch', label: 'Switch', test: (g) => !isHomebrewKey(g.titleId) },
  { id: 'homebrew', label: 'Homebrew', test: (g) => isHomebrewKey(g.titleId) },
  { id: 'played', label: t('Empezados'), test: (g) => g.playSeconds > 0 },
  { id: 'unplayed', label: t('Sin empezar'), test: (g) => g.playSeconds === 0 }
]

const SORTS: Record<Sort, (a: Game, b: Game) => number> = {
  recent: (a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0) || a.name.localeCompare(b.name, 'es'),
  hours: (a, b) => b.playSeconds - a.playSeconds || a.name.localeCompare(b.name, 'es'),
  name: (a, b) => a.name.localeCompare(b.name, 'es'),
  added: (a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0),
  size: (a, b) => gameBytes(b) - gameBytes(a)
}

let saved: { filter: Filter; sort: Sort; stats: boolean; storage: boolean; status: StatusFilter } = { filter: 'all', sort: 'recent', stats: false, storage: false, status: 'any' }

/** Un juego al azar entre los que se pueden jugar (de la lista que se ve, si hay alguno). */
export function randomGame(games: Game[]): Game | null {
  const playable = games.filter((g) => g.baseFile)
  return playable.length ? playable[Math.floor(Math.random() * playable.length)] : null
}

export function Library({
  lib,
  busy,
  run,
  onImport,
  onOpen,
  onStatus,
  libraryVersion
}: {
  lib: LibraryState | null
  busy: boolean
  run: (task: () => Promise<LibraryState>) => void
  onImport: () => void
  onOpen: (titleId: string) => void
  onStatus: (s: string) => void
  libraryVersion: number
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilterState] = useState<Filter>(saved.filter)
  const [sort, setSort] = useState<Sort>(saved.sort)
  const [showStats, setShowStats] = useState(saved.stats)
  const [showStorage, setShowStorage] = useState(saved.storage)
  const [status, setStatusFilter] = useState<StatusFilter>(saved.status)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [wishlist, setWishlist] = useState<CatalogItem[] | null>(null)
  const [wishlistError, setWishlistError] = useState(false)
  const [wishlistTick, setWishlistTick] = useState(0)
  const [wishSort, setWishSort] = useState<WishSort>('added')
  saved = { filter, sort, stats: showStats, storage: showStorage, status }
  const setFilter = (f: Filter) => {
    setFilterState(f)
    setRenaming(null)
    setConfirmDelete(false)
  }

  const collections = lib?.collections ?? []
  const current = filter.startsWith('col:') ? collections.find((c) => `col:${c.id}` === filter) : undefined
  // Si la colecciA3n elegida se borrA3, se vuelve a Todos.
  const activeFilter: Filter = filter.startsWith('col:') && !current ? 'all' : filter
  const wishlistView = activeFilter === 'wishlist'

  useEffect(() => {
    if (!wishlistView) return
    let live = true
    setWishlistError(false)
    const load = () =>
      api
        .wishlistItems()
        .then((items) => {
          if (live) setWishlist(items)
        })
        .catch(() => {
          if (live) setWishlistError(true)
        })
    void load()
    const off = api.onWishlistChanged(() => setWishlistTick((n) => n + 1))
    return () => {
      live = false
      off()
    }
  }, [wishlistView, libraryVersion, wishlistTick])

  const games = useMemo(() => {
    const matches = searchMatcher(query)
    const test = current
      ? (g: Game) => current.titleIds.includes(g.titleId)
      : FILTERS.find((f) => f.id === activeFilter)?.test
    const byStatus = (g: Game) => status === 'any' || (status === 'none' ? !g.status : g.status === status)
    return test ? (lib?.games ?? []).filter((g) => test(g) && byStatus(g) && matches(g.name)).sort(SORTS[sort]) : []
  }, [lib, query, activeFilter, current, sort, status])

  const wishGames = useMemo(() => {
    const matches = searchMatcher(query)
    const list = (wishlist ?? []).map((item, index) => ({ item, index })).filter(({ item }) => matches(item.name))
    if (wishSort === 'name') {
      return list.sort((a, b) => a.item.name.localeCompare(b.item.name, 'es')).map(({ item }) => item)
    }
    if (wishSort === 'released') {
      return list
        .sort(
          (a, b) =>
            (b.item.releaseDate ?? '').localeCompare(a.item.releaseDate ?? '') || a.item.name.localeCompare(b.item.name, 'es')
        )
        .map(({ item }) => item)
    }
    return list.sort((a, b) => b.index - a.index).map(({ item }) => item)
  }, [wishlist, query, wishSort])

  const totalHours = (lib?.games ?? []).reduce((s, g) => s + g.playSeconds, 0)

  return (
    <>
      <header className="topbar">
        <h1>{t('Biblioteca')}</h1>
        <input className="search" placeholder={t('Buscar en tus juegos…')} value={query} onChange={(e) => setQuery(e.target.value)} />
        <button
          className="ghost"
          title={t('Abre la ficha de un juego al azar (L3 en el mando)')}
          onClick={() => {
            if (wishlistView) {
              const item = wishGames.length ? wishGames[Math.floor(Math.random() * wishGames.length)] : null
              if (item) onOpen(item.titleId)
              else onStatus(t('No hay juegos para elegir'))
              return
            }
            const g = randomGame(games.length ? games : (lib?.games ?? []))
            if (g) onOpen(g.titleId)
            else onStatus(t('No hay juegos para elegir'))
          }}
        >
          {t('🎲 Al azar')}
        </button>
        <button className={`ghost ${showStats ? 'active' : ''}`} aria-pressed={showStats} onClick={() => setShowStats(!showStats)}>
          {t('Estadísticas')}
        </button>
        <button className={`ghost ${showStorage ? 'active' : ''}`} aria-pressed={showStorage} onClick={() => setShowStorage(!showStorage)}>
          {t('Espacio en disco')}
        </button>
        <button className="ghost" disabled={busy} title={t('Copia juegos a la carpeta de Okio (también puedes soltarlos en la ventana)')} onClick={onImport}>
          {t('+ Añadir juegos')}
        </button>
        <button className="ghost" disabled={busy} onClick={() => run(api.rescan)}>
          {t('Reescanear')}
        </button>
      </header>

      {showStats && lib && <StatsPanel games={lib.games} version={libraryVersion} />}
      {showStorage && lib && <StoragePanel games={lib.games} onOpen={onOpen} onStatus={onStatus} />}

      {lib && !lib.edenExe && (
        <div className="banner warn">
          {lib.edenMissing ? t('Eden ya no está en su carpeta.') : <>{t('No encuentro')} <code>eden.exe</code>.</>}{' '}
          <button className="link" onClick={() => run(async () => (await api.edenInstall(), api.getLibrary()))}>
            {lib.edenMissing ? t('Restaurar Eden') : t('Instalar Eden')}
          </button>{' '}
          {t('o')}{' '}
          <button className="link" onClick={() => run(api.pickEden)}>
            {t('seleccionarlo')}
          </button>
        </div>
      )}
      {lib && lib.gameDirs.length === 0 && (
        <div className="banner warn">{t('No hay carpetas de juegos. Añádelas en Eden o en Ajustes y pulsa Reescanear.')}</div>
      )}

      <div className="filters">
        {/* display: contents: agrupa los chips (el mando entra por el elegido) sin cambiar la fila. */}
        <div role="tablist" aria-label={t('Filtro')} style={{ display: 'contents' }}>
          {FILTERS.map((f) => (
            <button key={f.id} role="tab" aria-selected={activeFilter === f.id} className={`chip ${activeFilter === f.id ? 'active' : ''}`} onClick={() => setFilter(f.id)}>
              {f.label}
            </button>
          ))}
          <button
            role="tab"
            aria-selected={wishlistView}
            className={`chip ${wishlistView ? 'active' : ''}`}
            onClick={() => setFilter('wishlist')}
          >
            {t('Lista de deseos')}
            {wishlist && <span className="chip-count">{wishlist.length}</span>}
          </button>
          {collections.map((c) => {
            const id: Filter = `col:${c.id}`
            return (
              <button key={c.id} role="tab" aria-selected={activeFilter === id} className={`chip ${activeFilter === id ? 'active' : ''}`} onClick={() => setFilter(id)}>
                {c.id === 'fav' ? t('★ Favoritos') : c.name}
                <span className="chip-count">{c.titleIds.filter((t) => lib?.games.some((g) => g.titleId === t)).length}</span>
              </button>
            )
          })}
        </div>
        <button className="chip" onClick={() => setCreating(!creating)}>
          {t('+ Colección')}
        </button>
        <select
          className="select"
          value={wishlistView ? wishSort : sort}
          onChange={(e) => (wishlistView ? setWishSort(e.target.value as WishSort) : setSort(e.target.value as Sort))}
        >
          {wishlistView ? (
            <>
              <option value="added">{t('Añadido recientemente')}</option>
              <option value="released">{t('Lanzamiento más reciente')}</option>
              <option value="name">A–Z</option>
            </>
          ) : (
            <>
              <option value="recent">{t('Jugado recientemente')}</option>
              <option value="hours">{t('Más horas')}</option>
              <option value="name">A–Z</option>
              <option value="added">{t('Añadido recientemente')}</option>
              <option value="size">{t('Más espacio')}</option>
            </>
          )}
        </select>
        {!wishlistView && (
          <select className="select" aria-label={t('Estado del juego')} value={status} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}>
            <option value="any">{t('Cualquier estado')}</option>
            {GAME_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_ICON[s]} {statusLabel(s)} ({(lib?.games ?? []).filter((g) => g.status === s).length})
              </option>
            ))}
            <option value="none">{t('Sin estado')}</option>
          </select>
        )}
        {wishlistView ? (
          wishlist && (
            <span className="count">
              {wishGames.length}
              {wishGames.length !== wishlist.length && ` / ${wishlist.length}`} {t('juegos')}
            </span>
          )
        ) : (
          lib && (
            <span className="count">
              {lib.games.length} {t('juegos')}
              {totalHours > 0 && t(', {0} jugadas en total', formatHours(totalHours))}
            </span>
          )
        )}
      </div>

      {creating && (
        <form
          className="inline-form collection-bar"
          onSubmit={async (e) => {
            e.preventDefault()
            const n = newName.trim()
            if (!n) return
            const next = await api.createCollection(n)
            const made = next.collections.find((c) => c.name.toLowerCase() === n.toLowerCase())
            if (made) setFilter(`col:${made.id}`)
            onStatus(made ? t('Colección «{0}» creada. Añade juegos desde su ficha.', made.name) : t('No se pudo crear'))
            setNewName('')
            setCreating(false)
          }}
        >
          <input className="search" autoFocus maxLength={40} placeholder={t('Nombre de la colección nueva')} aria-label={t('Nombre de la colección nueva')} value={newName} onChange={(e) => setNewName(e.target.value)} />
          <button className="ghost" type="submit" disabled={!newName.trim()}>
            {t('Crear')}
          </button>
          <button className="link" type="button" onClick={() => setCreating(false)}>
            {t('Cancelar')}
          </button>
        </form>
      )}

      {current && current.id !== 'fav' && (
        <div className="collection-bar">
          {renaming !== null ? (
            <form
              className="inline-form"
              onSubmit={async (e) => {
                e.preventDefault()
                await api.renameCollection(current.id, renaming)
                setRenaming(null)
              }}
            >
              <input className="search" autoFocus maxLength={40} aria-label={t('Nuevo nombre')} value={renaming} onChange={(e) => setRenaming(e.target.value)} />
              <button className="ghost" type="submit" disabled={!renaming.trim()}>
                {t('Guardar')}
              </button>
              <button className="link" type="button" onClick={() => setRenaming(null)}>
                {t('Cancelar')}
              </button>
            </form>
          ) : confirmDelete ? (
            <>
              <span>{t('¿Borrar la colección «')}{current.name}{t('»? Los juegos no se tocan.')}</span>
              <button
                className="ghost danger"
                onClick={async () => {
                  await api.deleteCollection(current.id)
                  onStatus(t('Colección «{0}» borrada', current.name))
                  setFilter('all')
                }}
              >
                {t('Borrar')}
              </button>
              <button className="link" onClick={() => setConfirmDelete(false)}>
                {t('Cancelar')}
              </button>
            </>
          ) : (
            <>
              <button className="link" onClick={() => setRenaming(current.name)}>
                {t('Renombrar')}
              </button>
              <button className="link" onClick={() => setConfirmDelete(true)}>
                {t('Borrar colección')}
              </button>
            </>
          )}
        </div>
      )}

      {wishlistView ? (
        wishlistError ? (
          <EmptyState
            icon={ICONS.search}
            title={t('No se pudo cargar la lista de deseos')}
            action={{ label: t('Reintentar'), onClick: () => setWishlistTick((n) => n + 1) }}
          >
            {t('Comprueba la conexión e inténtalo de nuevo.')}
          </EmptyState>
        ) : !wishlist ? (
          <SkeletonGrid />
        ) : wishGames.length === 0 ? (
          wishlist.length === 0 ? (
            <EmptyState icon={ICONS.heart} title={t('Tu lista de deseos está vacía')}>
              {t('Pulsa «Lista de deseos» en la ficha de un juego para seguirlo aquí y en el Calendario.')}
            </EmptyState>
          ) : (
            <EmptyState icon={ICONS.search} title={t('Nada coincide')}>
              {t('Prueba con otro nombre o quita el filtro.')}
            </EmptyState>
          )
        ) : (
          <section className="grid">
            {wishGames.map((item) => (
              <ItemCard key={item.titleId} item={item} price={null} onOpen={() => onOpen(item.titleId)} />
            ))}
          </section>
        )
      ) : !lib ? (
        <SkeletonGrid />
      ) : games.length === 0 ? (
        current ? (
          <EmptyState icon={ICONS.games} title={current.id === 'fav' ? t('Aún no tienes favoritos') : t('Colección vacía')}>
            {current.id === 'fav' ? t('Abre la ficha de un juego y pulsa ☆ Favorito.') : t('Abre la ficha de un juego y pulsa Colecciones para añadirlo aquí.')}
          </EmptyState>
        ) : query || activeFilter !== 'all' || status !== 'any' ? (
          <EmptyState icon={ICONS.search} title={t('Nada coincide')}>
            {t('Prueba con otro nombre o quita el filtro.')}
          </EmptyState>
        ) : (
          <EmptyState icon={ICONS.games} title={t('Aún no hay juegos')} action={{ label: t('+ Añadir juegos'), onClick: onImport }}>
            {t('Pulsa Añadir juegos o suelta aquí tus .nsp, .nsz, .xci o .xcz. Okio también busca en las carpetas de juegos de Eden y en las que añadas en Ajustes.')}
          </EmptyState>
        )
      ) : (
        <section className="grid">
          {games.map((g) => (
            <GameCard key={g.titleId} game={g} onOpen={() => onOpen(g.titleId)} />
          ))}
        </section>
      )}

      {lib && lib.unidentified.length > 0 && (
        <footer className="footer" title={lib.unidentified.join('\n')}>
          {lib.unidentified.length} {t('ficheros sin identificar')}
        </footer>
      )}
    </>
  )
}
