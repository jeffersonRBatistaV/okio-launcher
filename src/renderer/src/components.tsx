import { t } from '../../shared/i18n.ts'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { AddonMeta, AddonSource, DownloadProgress, EdenStatus } from '../../shared/types.ts'
import { CriticBadge } from './critic.tsx'
import { parseDescription } from './description.ts'
import { api, formatSize, thumb } from './util.ts'
import { remainingText, STALLED_SPEED } from './eta.ts'

export function PosterCard({
  name,
  sub,
  image,
  badge,
  titleId,
  score,
  onOpen
}: {
  name: string
  sub?: ReactNode
  image?: string | null
  badge?: string
  /** Para X (ficha) con el mando y el menú del clic derecho. */
  titleId?: string
  /** Nota de Metacritic ya cacheada (si falta, se pide al mostrarse). */
  score?: number | null
  onOpen: () => void
}) {
  // Si la imagen no carga, se ve la inicial del juego en vez del icono de imagen rota.
  const [broken, setBroken] = useState(false)
  return (
    <button className="card" data-title={titleId} onClick={onOpen}>
      <div className="poster">
        {image && !broken ? (
          <img src={thumb(image)} alt="" loading="lazy" onError={() => setBroken(true)} />
        ) : (
          <GeneratedArt name={name} />
        )}
        {badge && <span className="badge">{badge}</span>}
        <CriticBadge titleId={titleId} score={score} />
      </div>
      <div className="card-title">{name}</div>
      {sub && <div className="card-sub">{sub}</div>}
    </button>
  )
}

/**
 * Portada para juegos sin imagen: un degradado con un tono propio de cada nombre (siempre el mismo
 * para el mismo juego), la inicial grande de fondo y el nombre abajo.
 */
export function GeneratedArt({ name }: { name: string }) {
  let h = 0
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)!) % 360
  return (
    <div className="generated-art" style={{ '--h': h } as CSSProperties}>
      <span className="generated-initial" aria-hidden="true">
        {[...name.trim()][0]?.toUpperCase()}
      </span>
      <span className="generated-name">{name}</span>
    </div>
  )
}

export function Hero({
  background,
  onBack,
  backLabel,
  children
}: {
  background?: string | null
  onBack: () => void
  backLabel: string
  children: ReactNode
}) {
  return (
    <div className={background ? "hero" : "hero plain"} style={background ? { backgroundImage: `url("${thumb(background, 1280)}")` } : undefined}>
      <div className="hero-shade" />
      <button className="back" onClick={onBack}>
        ← {backLabel}
      </button>
      <div className="hero-body">{children}</div>
    </div>
  )
}

export function Screenshots({ urls }: { urls: string[] }) {
  const [ok, setOk] = useState<Set<string>>(new Set())
  const [open, setOpen] = useState<number | null>(null)
  const visible = urls.filter((u) => ok.has(u))
  return (
    <>
      <div className="shots" style={visible.length ? undefined : { padding: 0 }}>
        {urls.map((s) => (
          <button
            key={s}
            className="shot"
            aria-label={t('Ver captura en grande')}
            style={ok.has(s) ? undefined : { display: 'none' }}
            onClick={() => setOpen(visible.indexOf(s))}
          >
            <img src={thumb(s, 1280)} alt="" onLoad={() => setOk((prev) => new Set(prev).add(s))} />
          </button>
        ))}
      </div>
      {open !== null && visible.length > 0 && <Lightbox urls={visible} start={open} onClose={() => setOpen(null)} />}
    </>
  )
}

/**
 * Visor de capturas a pantalla completa. Izquierda/derecha pasan de una a otra; B, Esc o un clic
 * fuera cierran. Atrapa el mando (data-pad-trap): las direcciones y B llegan aquí y no a la página.
 */
function Lightbox({ urls, start, onClose }: { urls: string[]; start: number; onClose: () => void }) {
  const [i, setI] = useState(start)
  const ref = useRef<HTMLDivElement>(null)
  const step = (d: number) => setI((n) => (n + d + urls.length) % urls.length)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const back = document.activeElement as HTMLElement | null
    const onMove = (e: Event) => {
      const dir = (e as CustomEvent<string>).detail
      if (dir === 'left') step(-1)
      if (dir === 'right') step(1)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation()
        onClose()
      }
    }
    el.addEventListener('padmove', onMove)
    el.addEventListener('padback', onClose)
    window.addEventListener('keydown', onKey, true)
    return () => {
      el.removeEventListener('padmove', onMove)
      el.removeEventListener('padback', onClose)
      window.removeEventListener('keydown', onKey, true)
      back?.focus({ preventScroll: true })
    }
  }, [])
  // En un portal: dentro de la página, la animación de entrada (transform) recortaría el position: fixed.
  return createPortal(
    <div className="lightbox" ref={ref} data-pad-trap role="dialog" aria-label={t('Capturas')} onClick={onClose}>
      <img key={urls[i]} src={thumb(urls[i], 1920)} alt="" onClick={(e) => e.stopPropagation()} />
      {urls.length > 1 && (
        <>
          <button className="lightbox-nav prev" aria-label={t('Anterior')} onClick={(e) => (e.stopPropagation(), step(-1))}>
            ‹
          </button>
          <button className="lightbox-nav next" aria-label={t('Siguiente')} onClick={(e) => (e.stopPropagation(), step(1))}>
            ›
          </button>
          <div className="lightbox-count">
            {i + 1} / {urls.length}
          </div>
        </>
      )}
    </div>,
    document.body
  )
}

/** Estado de Eden (versión, actualización, juego abierto), compartido por toda la app. */
export function useEden(): EdenStatus | null {
  const [s, setS] = useState<EdenStatus | null>(null)
  useEffect(() => {
    let live = true
    const off = api.onEdenStatus(setS)
    api.edenStatus().then((v) => live && setS((cur) => cur ?? v))
    return () => {
      live = false
      off()
    }
  }, [])
  return s
}

/** Progreso de descargas, compartido por toda la app. */
export function useDownloads(): Record<string, DownloadProgress> {
  const [map, setMap] = useState<Record<string, DownloadProgress>>({})
  useEffect(() => {
    let live = true
    const off = api.onDownloadProgress((p) => {
      setMap((m) => {
        if (p.state !== 'removed') return { ...m, [p.key]: p }
        const { [p.key]: _gone, ...rest } = m
        return rest
      })
    })
    // Lo que ya estaba en la cola (de otra sesión o de antes de abrir la ventana).
    api.listDownloads().then((list) => {
      if (!live) return
      setMap((m) => {
        const next = { ...m }
        for (const p of list) next[p.key] ??= p
        return next
      })
    })
    return () => {
      live = false
      off()
    }
  }, [])
  return map
}

export function downloadKey(addon: string, metaId: string): string {
  return `addon:${addon}#${metaId}`
}

export function isRunning(p: DownloadProgress | undefined): boolean {
  return !!p && (p.state === 'queued' || p.state === 'downloading' || p.state === 'extracting')
}

function downloadStateText(p: DownloadProgress): string {
  switch (p.state) {
    case 'queued': return t('En cola')
    case 'paused': return t('En pausa')
    case 'extracting': return t('Extrayendo…')
    case 'done': return t('Descargado')
    case 'error': return 'Error'
    default:
      if (p.detail) return p.detail
      return p.total ? `${Math.floor((p.received / p.total) * 100)} %` : t('Descargando')
  }
}

/** Lista de fuentes de uno o varios addons con progreso en vivo, pausa/cancelar/reintentar. */
export function SourceList({
  groups,
  meta,
  progress,
  onQueued,
  onDownloaded
}: {
  groups: { addon: string; addonName: string; sources: AddonSource[] }[]
  meta: AddonMeta
  progress: Record<string, DownloadProgress>
  onQueued: () => void
  /** Recibe la clave del homebrew descargado, o '' si no es homebrew. */
  onDownloaded: (homebrewKey: string) => void
}) {
  const [error, setError] = useState<string | null>(null)
  // Peticiones en vuelo (desde que se pulsa Descargar hasta que el main responde).
  const [pending, setPending] = useState<Set<string>>(new Set())
  // Descargas ya terminadas al abrir la ficha: no se vuelven a anunciar.
  const announced = useRef<Set<number> | null>(null)

  useEffect(() => {
    const done = groups
      .map((g) => progress[downloadKey(g.addon, meta.id)])
      .filter((p): p is DownloadProgress => p?.state === 'done' && p.finishedAt != null)
    if (!announced.current) {
      announced.current = new Set(done.map((p) => p.finishedAt!))
      return
    }
    for (const p of done) {
      if (announced.current.has(p.finishedAt!)) continue
      announced.current.add(p.finishedAt!)
      onDownloaded(p.homebrewKey ?? '')
    }
  }, [progress, groups, meta.id])

  async function start(addon: string, src: AddonSource) {
    setError(null)
    const key = downloadKey(addon, meta.id)
    setPending((s) => new Set(s).add(key))
    const res = await api.download(addon, meta, src)
    setPending((s) => { const n = new Set(s); n.delete(key); return n })
    if (!res.ok) setError(res.error ?? t('Error en la descarga'))
    else onQueued()
  }

  return (
    <div className="sources">
      {groups.map((g) =>
        g.sources.map((s, i) => {
          const key = downloadKey(g.addon, meta.id)
          const p = progress[key]
          const busy = pending.has(key)
          const pct = p?.total ? Math.min(100, (p.received / p.total) * 100) : 0
          const sizeLine = p
            ? p.state === 'done'
              ? formatSize(p.total || p.received)
              : p.total
                ? t('{0} de {1}', formatSize(p.received), formatSize(p.total))
                : p.received
                  ? formatSize(p.received)
                  : null
            : s.size ? formatSize(s.size) : null
          return (
            <div className={`source ${p?.state ?? ''}`} key={`${g.addon}-${i}`}>
              <div>
                <div className="source-head">
                  <span className="source-name">{s.name}</span>
                  {p && <span className="download-state">{downloadStateText(p)}</span>}
                </div>
                <Facts
                  className="source-sub"
                  items={[
                    g.addonName,
                    s.fileName,
                    sizeLine,
                    p?.state === 'downloading' && p.speed >= STALLED_SPEED ? `${formatSize(p.speed)}/s` : null,
                    p?.state === 'downloading' ? remainingText(p) : null,
                    p?.torrent && p.state === 'downloading' && !p.detail ? `${p.peers ?? 0} ${p.peers === 1 ? 'peer' : 'peers'}` : null
                  ]}
                />
                {s.description && !p && <div className="source-desc">{s.description}</div>}
                {p && p.state !== 'done' && p.state !== 'error' && (
                  <div className="download-bar"><span style={{ width: `${pct}%` }} /></div>
                )}
                {p?.state === 'error' && p.error && <div className="error small">{t(p.error)}</div>}
              </div>
              <div className="source-actions">
                {!p && (
                  <button className="ghost" disabled={busy} onClick={() => start(g.addon, s)}>
                    {busy ? t('Añadiendo…') : t('Descargar')}
                  </button>
                )}
                {p?.pausable && (p.state === 'downloading' || p.state === 'queued') && (
                  <button className="ghost" onClick={() => api.pauseDownload(p.key)}>{t('Pausar')}</button>
                )}
                {p?.pausable && (p.state === 'paused' || p.state === 'error') && (
                  <button className="ghost" onClick={() => api.resumeDownload(p.key)}>
                    {p.state === 'error' ? t('Reintentar') : t('Reanudar')}
                  </button>
                )}
                {p?.pausable && (isRunning(p) || p.state === 'paused' || p.state === 'error') && p.state !== 'extracting' && (
                  <button className="ghost" onClick={() => api.cancelDownload(p.key)}>{t('Cancelar')}</button>
                )}
              </div>
            </div>
          )
        })
      )}
      {error && <p className="error">{error}</p>}
    </div>
  )
}

/** Datos sueltos (fecha, género, jugadores…) separados por espacio, sin puntos medios. */
export function Facts({ items, className = 'facts' }: { items: (ReactNode | null | undefined | false | '')[]; className?: string }) {
  const shown = items.filter((x) => x !== null && x !== undefined && x !== false && x !== '')
  if (!shown.length) return null
  return (
    <div className={className}>
      {shown.map((x, i) => (
        <span key={i}>{x}</span>
      ))}
    </div>
  )
}


/** Pantalla vacía: un icono, qué pasa y qué hacer. */
export function EmptyState({
  icon,
  title,
  children,
  action
}: {
  icon: ReactNode
  title: string
  children?: ReactNode
  action?: { label: string; onClick: () => void }
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon" aria-hidden="true">
        {icon}
      </div>
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action && (
        <button className="play" data-autofocus="" onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </div>
  )
}

/** Iconos de línea para los estados vacíos (24 × 24, trazo del color del texto). */
export const ICONS = {
  download: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 4v11M7 10l5 5 5-5M5 19h14" />
    </svg>
  ),
  games: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 8h10a4 4 0 0 1 4 4l.6 4.2a2 2 0 0 1-3.6 1.4L16.5 16h-9l-1.5 1.6a2 2 0 0 1-3.6-1.4L3 12a4 4 0 0 1 4-4z" />
      <path d="M8 11v3M6.5 12.5h3" />
      <circle cx="15.5" cy="12" r=".8" fill="currentColor" />
      <circle cx="17" cy="13.7" r=".8" fill="currentColor" />
    </svg>
  ),
  search: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-4-4" />
    </svg>
  ),
  calendar: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="5" width="16" height="15" rx="3" />
      <path d="M4 10h16M9 3v4M15 3v4" />
    </svg>
  ),
  heart: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
      <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />
    </svg>
  )
}

/** Rejilla de tarjetas vacías que laten mientras llega el contenido. */
export function SkeletonGrid({ count = 14 }: { count?: number }) {
  return (
    <section className="grid" aria-busy="true" aria-label={t('Cargando')}>
      {Array.from({ length: count }, (_, i) => (
        <div className="card skeleton-card" key={i}>
          <div className="poster skeleton" />
          <div className="skeleton skeleton-line" />
          <div className="skeleton skeleton-line short" />
        </div>
      ))}
    </section>
  )
}

/** Descripción del catálogo o del addon, con párrafos y listas (ver parseDescription). */
export function Description({ text, className = 'description' }: { text: string; className?: string }) {
  return (
    <div className={className}>
      {parseDescription(text).map((b, i) =>
        b.type === 'p' ? (
          <p key={i}>{b.text}</p>
        ) : b.type === 'h' ? (
          <h3 key={i}>{b.text}</h3>
        ) : (
          <ul key={i}>
            {b.items.map((x, j) => (
              <li key={j}>{x}</li>
            ))}
          </ul>
        )
      )}
    </div>
  )
}
