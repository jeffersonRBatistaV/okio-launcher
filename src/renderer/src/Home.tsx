import { locale, t } from '../../shared/i18n.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AddonMeta, CatalogItem, CatalogQuery, Game, HomeRow, LibraryState, Price } from '../../shared/types.ts'
import { EmptyState, Facts, GeneratedArt, ICONS } from './components.tsx'
import { playSound } from './sounds.ts'
import { api, formatDate, formatHours, isHomebrewKey, launchMessage, thumb, timeAgo } from './util.ts'
import { gameDeleteTarget, useGameDeletion } from './DeleteGame.tsx'

export interface Nav {
  openTitle: (titleId: string) => void
  openAddon: (source: string, meta: AddonMeta) => void
  discover: (q: CatalogQuery) => void
  onStatus: (s: string) => void
}

/** Juegos de la fila: los últimos jugados primero, luego los más jugados y el resto por nombre. */
function shelfOrder(games: Game[]): Game[] {
  return [...games]
    .filter((g) => g.baseFile)
    .sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0) || b.playSeconds - a.playSeconds || a.name.localeCompare(b.name, 'es'))
    .slice(0, 16)
}

/** Etiqueta corta de cada fila para su pestaña en la bandeja. */
function trayLabel(r: HomeRow): string {
  if (r.id === 'new') return t('Novedades')
  if (r.id === 'deals') return t('Ofertas')
  if (r.id === 'bestsellers') return t('Más vendidos')
  if (r.id === 'upcoming') return t('Próximamente')
  if (r.id === 'wishlist') return t('Tu lista de deseos')
  if (r.id === 'added') return t('Añadidos')
  if (r.id === 'fav') return t('★ Favoritos')
  if (r.id.startsWith('because-')) return r.title.replace(`${t('Porque juegas a')} `, `${t('Si te gusta')} `)
  return r.title
}

/** Orden de la bandeja: lo nuevo y las ofertas primero; los addons al final. "Continuar jugando" ya es la fila grande. */
function trayOrder(r: HomeRow): number {
  const order = ['fav', 'col-', 'new', 'deals', 'bestsellers', 'because-', 'upcoming', 'wishlist', 'added', 'addon-']
  const i = order.findIndex((p) => r.id === p || (p.endsWith('-') && r.id.startsWith(p)))
  return i < 0 ? order.length : i
}

const TRAY_KEY = 'okio.homeTray'

export function Home({
  lib,
  nav,
  libraryVersion,
  streamMode = false
}: {
  lib: LibraryState | null
  nav: Nav
  libraryVersion: number
  /** En modo móvil un toque en la portada lanza el juego directamente. */
  streamMode?: boolean
}) {
  const [rows, setRows] = useState<HomeRow[] | null>(null)
  const [remote, setRemote] = useState<HomeRow[]>([])
  const [trayId, setTrayId] = useState<string>(() => localStorage.getItem(TRAY_KEY) ?? 'new')
  const [focus, setFocus] = useState(0)
  const tiles = useRef<(HTMLButtonElement | null)[]>([])
  const { deleteGame, deleteDialog } = useGameDeletion(nav.onStatus)

  useEffect(() => {
    api.homeRows().then(setRows)
    api
      .homeRemote()
      .then(setRemote)
      .catch(() => setRemote([]))
  }, [libraryVersion])

  const tray = useMemo(
    () =>
      [...(rows ?? []), ...remote]
        .filter((r) => r.id !== 'continue')
        .filter((r) => (r.items?.length ?? 0) + (r.games?.length ?? 0) + (r.addon?.metas.length ?? 0) > 0)
        .sort((a, b) => trayOrder(a) - trayOrder(b)),
    [rows, remote]
  )
  const trayRow = tray.find((r) => r.id === trayId) ?? tray[0]
  const strip = useRef<HTMLDivElement>(null)
  const shelf = useRef<HTMLDivElement>(null)
  /** Hasta dónde va la fila (no dónde está a mitad de animación), para que pulsar rápido no se acumule mal. */
  const target = useRef<number | null>(null)
  const settle = useRef(0)

  function pickTray(id: string) {
    if (id === trayRow?.id) return
    setTrayId(id)
    localStorage.setItem(TRAY_KEY, id)
    strip.current?.scrollTo({ left: 0 })
  }

  const games = useMemo(() => shelfOrder(lib?.games ?? []), [lib])
  const current = games[Math.min(focus, games.length - 1)]

  useEffect(() => {
    if (games.length === 0) {
      if (focus !== 0) setFocus(0)
    } else if (focus >= games.length) {
      setFocus(games.length - 1)
    }
  }, [games.length, focus])

  async function play(g: Game) {
    const res = await api.launch(g.titleId)
    const msg = launchMessage(res, g.meta?.name ?? g.name)
    if (msg) nav.onStatus(msg)
  }

  function choose(i: number) {
    if (i === focus) return
    setFocus(i)
    keepVisible(i)
  }

  /**
   * Desplaza la fila lo justo para que el juego resaltado (ya agrandado) quede entero en pantalla.
   * La posición se calcula sobre el diseño final, no sobre el actual: mientras la portada crece
   * el diseño aún se mueve, y medirlo entonces la dejaba pegada al borde o fuera de la pantalla.
   */
  function keepVisible(i: number) {
    const row = shelf.current
    const tile = tiles.current[i]
    if (!row || !tile) return
    const style = getComputedStyle(row)
    const pad = parseFloat(style.paddingLeft) || 0
    const gap = parseFloat(style.columnGap) || 0
    const size = tile.offsetWidth
    const grow = size * 0.1 // lo que sobresale la portada agrandada por cada lado (scale 1.2)
    // Hueco final del juego resaltado: su margen extra (grow) más la portada agrandada.
    const left = pad + i * (size + gap)
    const right = left + size + 2 * grow
    const max = Math.max(0, pad * 2 + games.length * size + (games.length - 1) * gap + 2 * grow - row.clientWidth)
    // Se deja siempre el margen de la página a cada lado (cabe el anillo de foco).
    let to = target.current ?? row.scrollLeft
    if (left < to + pad) to = left - pad
    if (right > to + row.clientWidth - pad) to = right - row.clientWidth + pad
    to = Math.min(max, Math.max(0, i === 0 ? 0 : to))
    target.current = to
    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    row.scrollTo({ left: to, behavior })
    // Mientras la portada crece la fila aún no mide su ancho final y el navegador recorta el destino:
    // se repite al acabar la animación (.28 s).
    clearTimeout(settle.current)
    settle.current = window.setTimeout(() => {
      if (target.current === to && Math.abs(row.scrollLeft - to) > 1) row.scrollTo({ left: to, behavior })
    }, 320)
  }

  if (!lib) {
    return (
      <div className="home" aria-busy="true" aria-label={t('Cargando tus juegos')}>
        <div className="home-head">
          <span className="skeleton skeleton-title" />
        </div>
        <div className="shelf">
          {Array.from({ length: 5 }, (_, i) => (
            <span key={i} className={`tile skeleton ${i === 0 ? 'focused' : ''}`} />
          ))}
        </div>
      </div>
    )
  }

  if (games.length === 0) {
    return (
      <div className="home">
        <EmptyState icon={ICONS.games} title={t('Aún no hay juegos')}>
          {t('Okio busca juegos en las carpetas de Eden y en las que añadas en Ajustes. También puedes descargar homebrew desde la Tienda.')}
        </EmptyState>
      </div>
    )
  }

  const art = current ? (current.meta?.bannerUrl ?? current.meta?.iconUrl) : undefined

  return (
    <div className="home">
      <Ambient url={thumb(art, 480) ?? null} />
      {current && (
        <div className="home-head">
          <h1>{current.meta?.name ?? current.name}</h1>
          <Facts
            className="home-facts"
            items={[
              current.playSeconds > 0 && t('{0} jugadas', formatHours(current.playSeconds)),
              current.lastPlayed && t('Última partida {0}', timeAgo(current.lastPlayed)),
              isHomebrewKey(current.titleId) && 'Homebrew'
            ]}
          />
        </div>
      )}

      <div className="shelf" role="list" aria-label={t('Tus juegos')} ref={shelf} data-wheel-x onWheel={() => (target.current = null)}>
        {games.map((g, i) => (
          <div role="listitem" key={g.titleId}>
            <button
              ref={(el) => {
                tiles.current[i] = el
              }}
              className={`tile ${i === focus ? 'focused' : ''}`}
              data-title={g.titleId}
              data-autofocus={i === 0 ? '' : undefined}
              // Vecinos fijos: medir posiciones mientras las portadas se animan hacía perder pulsaciones.
              // En los extremos no se sale de la fila: abajo lleva a Jugar y luego a los chips.
              data-nav-left={i > 0 ? `.shelf > :nth-child(${i}) .tile` : 'none'}
              data-nav-right={i < games.length - 1 ? `.shelf > :nth-child(${i + 2}) .tile` : 'none'}
              data-nav-down=".home-actions .play"
              data-sound={i === focus ? 'play' : undefined}
              aria-label={i === focus ? t('Jugar a {0}', g.meta?.name ?? g.name) : (g.meta?.name ?? g.name)}
              onFocus={() => choose(i)}
              // Con el ratón, el foco llegaría antes que el clic y lo seleccionaría ya, así que un solo
              // clic abría el juego. Se evita ese foco: el primer clic selecciona y el segundo abre.
              onMouseDown={(e) => {
                if (!streamMode) e.preventDefault()
              }}
              onClick={(e) => {
                if (streamMode) {
                  if (lib?.edenExe) {
                    playSound('play')
                    play(g)
                  } else choose(i)
                  return
                }
                if (i === focus) {
                  if (lib?.edenExe) play(g)
                } else {
                  playSound('move')
                  choose(i)
                  // Con el teclado o el mando (A), el foco ya estaba aquí; con el ratón se le da ahora.
                  if (e.detail > 0) e.currentTarget.focus({ preventScroll: true })
                }
              }}
            >
              <TileArt game={g} />
            </button>
          </div>
        ))}
      </div>

      {current && (
        <div className="home-actions">
          <button
            className="play big"
            data-sound="play"
            data-nav-up=".tile.focused"
            data-nav-down=".tray-tabs .chip.active"
            disabled={!lib?.edenExe}
            onClick={() => play(current)}
          >
            {t('Jugar')}
          </button>
          <button
            className="ghost big"
            data-sound="open"
            data-nav-up=".tile.focused"
            data-nav-down=".tray-tabs .chip.active"
            data-title={current.titleId}
            onClick={() => nav.openTitle(current.titleId)}
          >
            {t('Ver ficha')}
          </button>
          <button
            className="ghost danger big"
            data-nav-up=".tile.focused"
            data-nav-down=".tray-tabs .chip.active"
            onClick={() => deleteGame(gameDeleteTarget(current))}
          >
            {t('Eliminar')}
          </button>
          {lib && !lib.edenExe && (
            <button className="ghost big" data-nav-up=".tile.focused" data-nav-down=".tray-tabs .chip.active" onClick={() => void api.edenInstall()}>
              {lib.edenMissing ? t('Restaurar Eden') : t('Instalar Eden')}
            </button>
          )}
          {lib && !lib.edenExe && (
            <span className="muted">
              {lib.edenMissing ? t('Eden ya no está en su carpeta. Restáuralo para jugar.') : t('Instala o elige Eden en Ajustes para jugar.')}
            </span>
          )}
        </div>
      )}

      {deleteDialog}

      {!trayRow && !rows && (
        <section className="tray" aria-busy="true" aria-label={t('Cargando')}>
          <div className="tray-head">
            <div className="tray-tabs">
              {[110, 90, 130, 100].map((w, i) => (
                <span key={i} className="skeleton skeleton-chip" style={{ width: w }} />
              ))}
            </div>
          </div>
          <div className="strip">
            {Array.from({ length: 6 }, (_, i) => (
              <span key={i} className="strip-item skeleton" />
            ))}
          </div>
        </section>
      )}
      {trayRow && (
        <section className="tray" aria-label={t('Explorar')}>
          <div className="tray-head">
            <div className="tray-tabs" role="tablist" data-wheel-x>
              {tray.map((r) => (
                <button
                  key={r.id}
                  role="tab"
                  aria-selected={r.id === trayRow.id}
                  className={`chip ${r.id === trayRow.id ? 'active' : ''}`}
                  data-nav-up=".home-actions .play"
                  data-nav-down=".strip .strip-item"
                  title={r.subtitle ? `${r.title} · ${r.subtitle}` : r.title}
                  onClick={() => pickTray(r.id)}
                  onFocus={() => document.body.classList.contains('pad-nav') && pickTray(r.id)}
                >
                  {trayLabel(r)}
                </button>
              ))}
            </div>
            {trayRow.discover && (
              <button className="link tray-all" onClick={() => nav.discover(trayRow.discover!)}>
                {t('Ver todo')}
              </button>
            )}
          </div>
          <div className="strip" ref={strip} role="tabpanel" data-wheel-x>
            {trayRow.items?.slice(0, 16).map((it) => (
              <StripItem
                key={it.titleId}
                image={it.iconUrl}
                name={it.name}
                sub={itemSub(it)}
                titleId={it.titleId}
                onOpen={() => nav.openTitle(it.titleId)}
              />
            ))}
            {trayRow.games?.map((g) => (
              <StripItem
                key={g.titleId}
                image={g.meta?.iconUrl ?? g.meta?.bannerUrl}
                name={g.meta?.name ?? g.name}
                sub={g.addedAt ? t('Añadido {0}', timeAgo(g.addedAt)) : isHomebrewKey(g.titleId) ? 'Homebrew' : t('En tu biblioteca')}
                titleId={g.titleId}
                onOpen={() => nav.openTitle(g.titleId)}
              />
            ))}
            {trayRow.addon?.metas.map((m) => (
              <StripItem
                key={m.id}
                image={m.poster}
                name={m.name}
                sub={m.author ?? trayRow.subtitle ?? ''}
                onOpen={() => nav.openAddon(trayRow.addon!.source, m)}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

/** Segunda línea de una tarjeta de la bandeja: oferta, ventas, nota o fecha, según lo que haya. */
function itemSub(it: CatalogItem & { price?: Price | null }): string {
  const rating = it.metascore != null ? `Metacritic ${it.metascore}` : null
  if (it.price?.sale) return t('{0} (antes {1}){2}', it.price.sale, it.price.regular, rating ? ` · ${rating}` : '')
  if (it.sold) return t('{0} millones vendidos{1}', it.sold.toLocaleString(locale()), rating ? ` · ${rating}` : '')
  const base = it.releaseDate ? formatDate(it.releaseDate) : (it.publisher ?? '')
  return [rating, base].filter(Boolean).join(' · ')
}

function StripItem({
  image,
  name,
  sub,
  titleId,
  onOpen
}: {
  image?: string | null
  name: string
  sub: string
  titleId?: string
  onOpen: () => void
}) {
  return (
    <button
      className="strip-item"
      data-title={titleId}
      data-sound="open"
      data-nav-up=".tray-tabs .chip.active"
      onClick={onOpen}
      title={name}
    >
      {image ? <img src={thumb(image, 96)} alt="" loading="lazy" /> : <i />}
      <span>
        <b>{name}</b>
        <span className="muted">{sub}</span>
      </span>
    </button>
  )
}

/**
 * Fondo de Inicio: la portada del juego enfocado, muy difuminada, que se funde con la anterior
 * al cambiar de juego. Se guardan las dos últimas para el fundido.
 */
function Ambient({ url }: { url: string | null }) {
  const [layers, setLayers] = useState<{ url: string; n: number }[]>([])
  const counter = useRef(0)
  useEffect(() => {
    if (!url) return
    // Pequeña espera: al recorrer la fila deprisa no se cargan todas las portadas por el camino.
    const id = setTimeout(() => {
      counter.current += 1
      const n = counter.current
      setLayers((prev) => (prev.at(-1)?.url === url ? prev : [...prev.slice(-1), { url, n }]))
    }, 120)
    return () => clearTimeout(id)
  }, [url])
  return (
    <div className="ambient" aria-hidden="true">
      {layers.map((l) => (
        <img key={l.n} src={l.url} alt="" />
      ))}
    </div>
  )
}

function TileArt({ game }: { game: Game }) {
  const [broken, setBroken] = useState(false)
  const image = game.meta?.iconUrl ?? game.meta?.bannerUrl
  return (
    <>
      {image && !broken ? (
        <img src={thumb(image, 480)} alt="" loading="lazy" onError={() => setBroken(true)} />
      ) : (
        <GeneratedArt name={game.meta?.name ?? game.name} />
      )}
      {isHomebrewKey(game.titleId) && <span className="badge">Homebrew</span>}
    </>
  )
}
