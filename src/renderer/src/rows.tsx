import { locale, t } from '../../shared/i18n.ts'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { AddonMeta, CatalogItem, Game, Price } from '../../shared/types.ts'
import { Facts, PosterCard } from './components.tsx'
import { formatDate, formatHours, isHomebrewKey, timeAgo } from './util.ts'
import { STATUS_ICON, statusLabel } from './Journal.tsx'

/** Fila horizontal con desplazamiento, como las del Board de Stremio. */
export function Row({
  title,
  subtitle,
  onSeeAll,
  children
}: {
  title: string
  subtitle?: string
  onSeeAll?: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const scroll = (dir: number) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.85, behavior: 'smooth' })
  // Las flechas solo aparecen si la fila no cabe, y cada una se apaga al llegar a su extremo.
  const [edges, setEdges] = useState({ overflow: false, start: true, end: true })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const max = el.scrollWidth - el.clientWidth
      setEdges({ overflow: max > 4, start: el.scrollLeft <= 4, end: el.scrollLeft >= max - 4 })
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    const ro = new ResizeObserver(update)
    ro.observe(el)
    // Las tarjetas llegan después (cargan), así que también se mira cuando cambia el contenido.
    const mo = new MutationObserver(update)
    mo.observe(el, { childList: true })
    return () => {
      el.removeEventListener('scroll', update)
      ro.disconnect()
      mo.disconnect()
    }
  }, [])
  return (
    <section className="row">
      <div className="row-head">
        <h2>{title}</h2>
        {subtitle && <span className="row-sub">{subtitle}</span>}
        <div className="row-actions">
          {onSeeAll && (
            <button className="link" onClick={onSeeAll}>
              {t('Ver todo')}
            </button>
          )}
          {edges.overflow && (
            <>
              <button className="arrow" onClick={() => scroll(-1)} aria-label={t('Anterior')} disabled={edges.start}>
                ‹
              </button>
              <button className="arrow" onClick={() => scroll(1)} aria-label={t('Siguiente')} disabled={edges.end}>
                ›
              </button>
            </>
          )}
        </div>
      </div>
      <div className="row-track" ref={ref}>
        {children}
      </div>
    </section>
  )
}

export function GameCard({ game, onOpen }: { game: Game; onOpen: () => void }) {
  const hours = formatHours(game.playSeconds)
  const sub = hours || game.lastPlayed ? <Facts className="card-facts" items={[hours, timeAgo(game.lastPlayed)]} /> : null
  return (
    <PosterCard
      name={game.name}
      image={game.meta?.iconUrl ?? game.meta?.bannerUrl}
      badge={
        !game.baseFile
          ? t('Sin base')
          : game.status === 'finished' || game.status === 'completed'
            ? `${STATUS_ICON[game.status]} ${statusLabel(game.status)}`
            : isHomebrewKey(game.titleId)
              ? 'Homebrew'
              : undefined
      }
      titleId={game.titleId}
      sub={sub || game.meta?.publisher || (isHomebrewKey(game.titleId) ? 'Homebrew' : game.titleId)}
      onOpen={onOpen}
    />
  )
}

export function ItemCard({
  item,
  price,
  showDate = true,
  onOpen
}: {
  item: CatalogItem
  price?: Price | null
  showDate?: boolean
  onOpen: () => void
}) {
  const priceLabel = price?.sale ? (
    <span className="price">
      <s>{price.regular}</s> <b>{price.sale}</b>
    </span>
  ) : null
  return (
    <PosterCard
      name={item.name}
      image={item.iconUrl}
      badge={item.owned ? t('En biblioteca') : item.wished ? '♥' : undefined}
      titleId={item.titleId}
      score={item.metascore}
      sub={
        priceLabel ??
        (item.sold ? (
          <Facts className="card-facts" items={[t('{0} millones vendidos', item.sold.toLocaleString(locale()))]} />
        ) : (
          <Facts className="card-facts" items={[item.publisher, showDate && item.releaseDate && formatDate(item.releaseDate)]} />
        ))
      }
      onOpen={onOpen}
    />
  )
}

export function MetaCard({ meta, onOpen }: { meta: AddonMeta; onOpen: () => void }) {
  return (
    <PosterCard
      name={meta.name}
      image={meta.poster}
      sub={<Facts className="card-facts" items={[meta.author, meta.version && `v${meta.version}`]} />}
      onOpen={onOpen}
    />
  )
}
