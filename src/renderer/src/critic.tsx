import { t } from '../../shared/i18n.ts'
import { useEffect, useRef, useState } from 'react'
import type { CriticRating } from '../../shared/types.ts'
import { api, formatDate } from './util.ts'

const cache = new Map<string, CriticRating | null>()
const fullCache = new Map<string, CriticRating | null>()
const pending = new Map<string, Promise<CriticRating | null>>()

/** Nota ya conocida por esta ventana: undefined si aún no se ha pedido. */
export function peekRating(titleId: string, detailed = false): CriticRating | null | undefined {
  if (detailed) {
    if (fullCache.has(titleId)) return fullCache.get(titleId)
    if (cache.has(titleId)) return cache.get(titleId)
    return undefined
  }
  return cache.has(titleId) ? cache.get(titleId) : undefined
}

export function loadRating(titleId: string, detailed = false): Promise<CriticRating | null> {
  const target = detailed ? fullCache : cache
  if (target.has(titleId)) return Promise.resolve(target.get(titleId)!)
  const key = `${detailed ? 'full' : 'basic'}|${titleId}`
  let p = pending.get(key)
  if (!p) {
    p = api
      .criticRating(titleId, detailed)
      .then((r) => {
        target.set(titleId, r)
        if (detailed && r) cache.set(titleId, r)
        pending.delete(key)
        return r
      })
      .catch(() => {
        pending.delete(key)
        return null
      })
    pending.set(key, p)
  }
  return p
}

export function scoreTone(score: number): 'good' | 'mid' | 'low' {
  return score >= 75 ? 'good' : score >= 50 ? 'mid' : 'low'
}

/**
 * Nota de Metacritic en la portada. Si no viene en el catálogo, se pide solo
 * cuando la tarjeta se acerca a la pantalla.
 */
export function CriticBadge({ titleId, score }: { titleId?: string; score?: number | null }) {
  const usable = !!titleId && !titleId.startsWith('addon:')
  const [fetched, setFetched] = useState<{ rating: CriticRating | null } | null>(() => {
    if (!usable || !titleId) return null
    const known = peekRating(titleId)
    return known === undefined ? null : { rating: known }
  })
  const ref = useRef<HTMLSpanElement>(null)
  const pending = usable && score == null && fetched === null

  useEffect(() => {
    if (!pending || !titleId) return
    const el = ref.current
    if (!el) return
    let done = false
    const start = () => {
      if (done) return
      done = true
      loadRating(titleId).then((r) => setFetched({ rating: r }))
    }
    if (!('IntersectionObserver' in window)) {
      start()
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect()
          start()
        }
      },
      { rootMargin: '400px' }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [pending, titleId])

  const info = fetched?.rating ?? null
  const shownScore = score ?? info?.score ?? null
  if (pending) return <span ref={ref} className="score-probe" aria-hidden="true" />
  if (shownScore == null) return null
  const tip = [
    t('Metacritic: {0} de 100', shownScore),
    info?.reviewCount != null ? t('{0} críticas', info.reviewCount) : null,
    info?.verdict && t(info.verdict)
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <span
      className={`score-badge ${scoreTone(shownScore)}`}
      title={tip}
      aria-label={t('Metacritic {0} de 100', shownScore)}
    >
      {shownScore}
    </span>
  )
}

/** Resumen de la crítica en la ficha: nota, veredicto, reparto y reseñas destacadas. */
export function CriticPanel({ rating }: { rating: CriticRating }) {
  const total = (rating.positive ?? 0) + (rating.mixed ?? 0) + (rating.negative ?? 0)
  const pct = (n: number | null) => (total > 0 && n != null ? (n / total) * 100 : 0)
  return (
    <section className="critic-panel" aria-label={t('Puntuación de la crítica')}>
      <h2>{t('Crítica')}</h2>
      <div className="critic-summary">
        <div className={`critic-score ${scoreTone(rating.score)}`}>
          <b>{rating.score}</b>
          <span>Metacritic</span>
        </div>
        <div className="critic-summary-text">
          {rating.verdict && <div className="critic-verdict">{t(rating.verdict)}</div>}
          {rating.reviewCount != null && (
            <div className="muted small">
              {t('Basada en')} {rating.reviewCount} {rating.reviewCount === 1 ? t('crítica') : t('críticas')} {t('de medios.')}
            </div>
          )}
          {total > 0 && (
            <>
              <div className="critic-bar" aria-hidden="true">
                <span className="pos" style={{ width: `${pct(rating.positive)}%` }} />
                <span className="mix" style={{ width: `${pct(rating.mixed)}%` }} />
                <span className="neg" style={{ width: `${pct(rating.negative)}%` }} />
              </div>
              <div className="critic-breakdown">
                <span>
                  <i className="pos" /> {rating.positive ?? 0} {t('positivas')}
                </span>
                <span>
                  <i className="mix" /> {rating.mixed ?? 0} {t('mixtas')}
                </span>
                <span>
                  <i className="neg" /> {rating.negative ?? 0} {t('negativas')}
                </span>
              </div>
            </>
          )}
          {rating.url && (
            <button className="link" onClick={() => api.openExternal(rating.url!)}>
              {t('Ver todas las críticas en Metacritic')}
            </button>
          )}
        </div>
      </div>
      {rating.reviews.length > 0 && (
        <div className="critic-quotes">
          {rating.reviews.map((r, i) => (
            <figure className="critic-quote" key={`${r.publication}-${i}`}>
              <blockquote>{r.quote}</blockquote>
              <figcaption>
                <span className={`critic-quote-score ${scoreTone(r.score)}`}>{r.score}</span>
                <span>
                  <b>{r.publication}</b>
                  {r.author && ` · ${r.author}`}
                  {r.date && ` · ${formatDate(r.date)}`}
                </span>
                {r.url && (
                  <button className="link" onClick={() => api.openExternal(r.url!)}>
                    {t('Leer')}
                  </button>
                )}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </section>
  )
}
