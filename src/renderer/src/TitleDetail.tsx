import { t } from '../../shared/i18n.ts'
import { useEffect, useState } from 'react'
import type { AddonSource, CatalogItem, CatalogQuery, Collection, CriticRating, DownloadProgress, Game, GameFile, Price, TitleMeta } from '../../shared/types.ts'
import { Description, Facts, Hero, Screenshots, SourceList } from './components.tsx'
import { CriticPanel, loadRating, peekRating, scoreTone } from './critic.tsx'
import { CollectionsPanel, EditPanel, ModsSection, SavesSection, ShotsSection, useGameExtras } from './GameExtras.tsx'
import { withoutIntro } from './description.ts'
import { ItemCard, Row } from './rows.tsx'
import { api, eshopSearch, formatDate, formatHours, formatSize, formatVersion, timeAgo, youtubeSearch } from './util.ts'

type SourceGroup = { addon: string; addonName: string; sources: AddonSource[] }

/** Ficha de un título de Switch: de la biblioteca, del catálogo, o ambas cosas. */
export function TitleDetail({
  titleId,
  game,
  edenExe,
  backLabel,
  onBack,
  onStatus,
  progress,
  onOpenTitle,
  onDiscover,
  collections,
  playing,
  extrasVersion
}: {
  collections: Collection[]
  /** Hay un juego abierto en Eden (no se pueden tocar partidas ni mods). */
  playing: boolean
  /** Cambia al cerrar un juego: se vuelven a leer partidas y capturas. */
  extrasVersion: number
  onOpenTitle: (titleId: string) => void
  onDiscover: (q: CatalogQuery) => void
  titleId: string
  game: Game | null
  edenExe: string | null
  backLabel: string
  onBack: () => void
  onStatus: (s: string) => void
  progress: Record<string, DownloadProgress>
}) {
  const [catalogMeta, setCatalogMeta] = useState<TitleMeta | null>(null)
  const [rating, setRating] = useState<CriticRating | null>(() => peekRating(titleId, true) ?? null)
  const [price, setPrice] = useState<Price | null>(null)
  const [wished, setWished] = useState(false)
  const [sources, setSources] = useState<SourceGroup[] | null>(null)
  const [launching, setLaunching] = useState(false)
  const [similar, setSimilar] = useState<CatalogItem[]>([])
  const [samePublisher, setSamePublisher] = useState<CatalogItem[]>([])
  /** Ficheros pendientes de confirmar para mandar a la Papelera. */
  const [toDelete, setToDelete] = useState<GameFile[] | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [panel, setPanel] = useState<'collections' | 'edit' | null>(null)

  async function confirmDelete() {
    if (!toDelete || !game) return
    setDeleting(true)
    const all = [game.baseFile, ...game.updates, ...game.dlc].filter(Boolean).length
    const whole = toDelete.length === all
    const res = await api.deleteGameFiles(titleId, whole ? undefined : toDelete.map((f) => f.path))
    setDeleting(false)
    setToDelete(null)
    if (res.failed.length) {
      onStatus(t('No se pudieron mover {0} ficheros a la Papelera. Cierra Eden si está abierto e inténtalo de nuevo.', res.failed.length))
      return
    }
    onStatus(whole ? t('{0} se ha movido a la Papelera', name) : t('{0} {1} a la Papelera', res.removed, res.removed === 1 ? t('fichero movido') : t('ficheros movidos')))
    if (whole) onBack()
  }

  const isHomebrew = titleId.startsWith('addon:')
  const m = game?.meta ?? catalogMeta
  const owned = !!game?.baseFile
  const name = game?.name ?? m?.name ?? titleId
  const switchGame = /^[0-9A-F]{16}$/i.test(titleId)
  const [extras, setExtras] = useGameExtras(titleId, !!game && switchGame, extrasVersion)
  const fav = !!collections.find((c) => c.id === 'fav')?.titleIds.includes(titleId)
  const inCollections = collections.filter((c) => c.id !== 'fav' && c.titleIds.includes(titleId)).length

  useEffect(() => {
    if (isHomebrew) return
    let live = true
    api.titleMeta(titleId).then((meta) => {
      if (!live) return
      setCatalogMeta(meta)
      if (meta?.nsuId) api.price(meta.nsuId).then((p) => live && setPrice(p))
    })
    api.isWished(titleId).then((w) => live && setWished(w))
    api.similar(titleId).then((s) => live && setSimilar(s))
    api.addonSources(null, titleId).then((s) => live && setSources(s))
    return () => {
      live = false
    }
  }, [titleId, owned, isHomebrew])

  useEffect(() => {
    if (isHomebrew) return
    let live = true
    loadRating(titleId, true).then((r) => {
      if (live) setRating(r)
    })
    return () => {
      live = false
    }
  }, [titleId, isHomebrew])

  const publisher = m?.publisher ?? null
  useEffect(() => {
    if (!publisher || isHomebrew) return
    let live = true
    api.catalogQuery({ publisher, sort: 'recent', limit: 24 }).then((p) => {
      if (live) setSamePublisher(p.items.filter((i) => i.titleId !== titleId))
    })
    return () => {
      live = false
    }
  }, [publisher, titleId, isHomebrew])

  async function play() {
    setLaunching(true)
    const res = await api.launch(titleId)
    onStatus(res.ok ? t('Abriendo {0} en Eden', name) : `Error: ${res.error}`)
    setTimeout(() => setLaunching(false), 3000)
  }

  const facts = [
    rating &&
      (rating.url ? (
        <button
          className={`pill-link score-pill ${scoreTone(rating.score)}`}
          title={t('Ver las críticas en Metacritic')}
          onClick={() => api.openExternal(rating.url!)}
        >
          Metacritic {rating.score}
          {rating.reviewCount != null && ' ' + t('· {0} críticas', rating.reviewCount)}
        </button>
      ) : (
        <b className={`score-pill ${scoreTone(rating.score)}`} title={t('Puntuación de la crítica en Metacritic')}>
          Metacritic {rating.score}
          {rating.reviewCount != null && ' ' + t('· {0} críticas', rating.reviewCount)}
        </b>
      )),
    m?.releaseDate && formatDate(m.releaseDate),
    // Cada género lleva a Descubrir filtrado por él (en homebrew no hay catálogo de la eShop que filtrar).
    ...(m?.genres ?? []).map((g) =>
      isHomebrew ? (
        g
      ) : (
        <button key={g} className="pill-link" title={t('Ver juegos de {0}', g)} onClick={() => onDiscover({ genre: g })}>
          {g}
        </button>
      )
    ),
    m?.players ? (m.players > 1 ? t('{0} jugadores', m.players) : t('1 jugador')) : null,
    m?.ageRating != null ? `+${m.ageRating}` : null,
    !owned && m?.size ? formatSize(m.size) : null
  ].filter(Boolean)

  return (
    <article className="detail">
      <Hero background={m?.bannerUrl} onBack={onBack} backLabel={backLabel}>
        <h1>{name}</h1>
        {m?.publisher &&
          (isHomebrew ? (
            <div className="publisher">{m.publisher}</div>
          ) : (
            <button className="publisher pill-link-text" title={t('Ver juegos de {0}', m.publisher)} onClick={() => onDiscover({ publisher: m.publisher! })}>
              {m.publisher}
            </button>
          ))}
        <Facts className="facts pills" items={facts} />
        {game && (game.playSeconds > 0 || game.lastPlayed) && (
          <div className="progress-line">
            {game.playSeconds > 0 && <span>{formatHours(game.playSeconds)} {t('jugadas')}</span>}
            {game.lastPlayed && <span>{t('Última partida')} {timeAgo(game.lastPlayed)}</span>}
          </div>
        )}
        <div className="actions">
          {owned ? (
            <button className="play" disabled={!edenExe || launching} onClick={play}>
              {t('Jugar')}
            </button>
          ) : (
            !isHomebrew && (
              <button className="play" onClick={() => api.openExternal(eshopSearch(name))}>
                {price?.sale ?? price?.regular ? t('Comprar por {0}', price?.sale ?? price?.regular) : t('Ver en la eShop')}
              </button>
            )
          )}
          {!isHomebrew && (
            <button
              className={`ghost ${wished ? 'wished' : ''}`}
              onClick={async () => setWished(await api.toggleWish(titleId))}
            >
              {wished ? t('♥ En tu lista') : t('♡ Lista de deseos')}
            </button>
          )}
          {game && (
            <button
              className={`ghost ${fav ? 'wished' : ''}`}
              aria-pressed={fav}
              onClick={async () => {
                await api.toggleCollection('fav', titleId)
                onStatus(fav ? t('{0} ya no está en Favoritos', name) : t('{0} añadido a Favoritos', name))
              }}
            >
              {fav ? t('★ Favorito') : t('☆ Favorito')}
            </button>
          )}
          {game && (
            <button className={`ghost ${panel === 'collections' ? 'active' : ''}`} onClick={() => setPanel(panel === 'collections' ? null : 'collections')}>
              {t('Colecciones')}{inCollections > 0 && ` (${inCollections})`}
            </button>
          )}
          <button className="ghost" onClick={() => api.openExternal(youtubeSearch(name))}>
            {t('Tráiler')}
          </button>
          {game && (
            <button className={`ghost ${panel === 'edit' ? 'active' : ''}`} onClick={() => setPanel(panel === 'edit' ? null : 'edit')}>
              {t('Editar')}
            </button>
          )}
        </div>
        {price?.sale && price.regular && (
          <p className="hint">
            {t('Oferta:')} {price.sale} {t('(antes')} {price.regular})
            {price.saleEnds && ' ' + t('hasta el {0}', formatDate(price.saleEnds.slice(0, 10)))}
          </p>
        )}
        {owned && price?.regular && !price.sale && <p className="muted small">{t('Precio en eShop:')} {price.regular}</p>}
        {game && !game.baseFile && <p className="hint">{t('Tienes actualizaciones o DLC, pero no el juego base.')}</p>}
      </Hero>

      <div className="detail-body">
        {game && panel === 'collections' && (
          <CollectionsPanel titleId={titleId} collections={collections} onStatus={onStatus} onClose={() => setPanel(null)} />
        )}
        {game && panel === 'edit' && <EditPanel game={game} extras={extras} onStatus={onStatus} onClose={() => setPanel(null)} />}
        {sources && sources.length > 0 && (
          <>
            <h2>{t('Fuentes de tus addons')}</h2>
            <SourceList
              groups={sources}
              meta={{ id: titleId, name }}
              progress={progress}
              onQueued={() => onStatus(t('{0} añadido a Descargas', name))}
              onDownloaded={() => onStatus(t('{0} descargado', name))}
            />
          </>
        )}

        {m?.intro && <p className="intro">{m.intro}</p>}
        {m?.description ? (
          <Description text={withoutIntro(m.description, m.intro)} />
        ) : (
          <p className="description muted">{t('Sin ficha en el catálogo para')} {titleId}.</p>
        )}

        {rating && <CriticPanel rating={rating} />}

        {m && m.screenshots.length > 0 && <Screenshots urls={m.screenshots} />}

        {game && extras && (
          <>
            <ShotsSection titleId={titleId} extras={extras} />
            <SavesSection titleId={titleId} extras={extras} setExtras={setExtras} playing={playing} onStatus={onStatus} />
            {owned && <ModsSection titleId={titleId} extras={extras} setExtras={setExtras} playing={playing} onStatus={onStatus} />}
          </>
        )}

        {game && (
          <>
            <div className="files-head">
              <h2>{t('Ficheros')}</h2>
              <button
                className="ghost danger"
                onClick={() => setToDelete([game.baseFile, ...game.updates, ...game.dlc].filter((f): f is GameFile => !!f))}
              >
                {t('Eliminar juego')}
              </button>
            </div>
            {toDelete && (
              <div className="confirm" role="alertdialog" aria-label={t('Confirmar eliminación')}>
                <p>
                  {toDelete.length === 1 ? t('Se moverá {0}', toDelete[0].fileName) : t('Se moverán {0} ficheros', toDelete.length)} (
                  {formatSize(toDelete.reduce((n, f) => n + f.size, 0))}{t(') a la Papelera de reciclaje.')} {toDelete.length === 1 ? t('Podrás recuperarlo desde ahí.') : t('Podrás recuperarlos desde ahí.')}
                  {toDelete.some((f) => f === game.baseFile) && ` ${t('Las horas jugadas y las partidas guardadas de Eden se conservan.')}`}
                </p>
                <div className="actions">
                  <button className="play danger" disabled={deleting} onClick={confirmDelete}>
                    {deleting ? t('Moviendo…') : t('Mover a la Papelera')}
                  </button>
                  <button className="ghost" disabled={deleting} onClick={() => setToDelete(null)}>
                    {t('Cancelar')}
                  </button>
                </div>
              </div>
            )}
            <table className="files">
              <tbody>
                {game.baseFile && <FileRow label={isHomebrew ? 'Homebrew' : t('Juego base')} f={game.baseFile} />}
                {game.updates.map((f) => (
                  <FileRow key={f.path} label={t('Actualización {0}', formatVersion(f.version))} f={f} onDelete={() => setToDelete([f])} />
                ))}
                {game.dlc.map((f) => (
                  <FileRow key={f.path} label="DLC" f={f} onDelete={() => setToDelete([f])} />
                ))}
              </tbody>
            </table>
          </>
        )}

        {similar.length > 0 && (
          <Row title={t('Similares')}>
            {similar.map((it) => (
              <ItemCard key={it.titleId} item={it} onOpen={() => onOpenTitle(it.titleId)} />
            ))}
          </Row>
        )}
        {samePublisher.length > 0 && publisher && (
          <Row title={t('Más de {0}', publisher)} onSeeAll={() => onDiscover({ publisher })}>
            {samePublisher.map((it) => (
              <ItemCard key={it.titleId} item={it} onOpen={() => onOpenTitle(it.titleId)} />
            ))}
          </Row>
        )}

        {!isHomebrew && (
          <dl className="meta">
            <dt>Title ID</dt>
            <dd>{titleId}</dd>
            {m?.languages.length ? (
              <>
                <dt>{t('Idiomas')}</dt>
                <dd>{m.languages.join(', ')}</dd>
              </>
            ) : null}
            {m?.ratingContent.length ? (
              <>
                <dt>{t('Contenido')}</dt>
                <dd>{m.ratingContent.join(', ')}</dd>
              </>
            ) : null}
          </dl>
        )}
      </div>
    </article>
  )
}

function FileRow({ label, f, onDelete }: { label: string; f: GameFile; onDelete?: () => void }) {
  return (
    <tr>
      <td className="file-kind">{label}</td>
      <td className="file-name" title={f.path}>
        {f.fileName}
      </td>
      <td className="file-size">{formatSize(f.size)}</td>
      <td className="file-action">
        {onDelete && (
          <button className="link" onClick={onDelete}>
            {t('Eliminar')}
          </button>
        )}
      </td>
    </tr>
  )
}
