import { locale, t } from '../../shared/i18n.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Game } from '../../shared/types.ts'
import { padActivityAt, setPadInterceptor } from './pad.ts'
import { formatHours, thumb } from './util.ts'

/** Minutos sin tocar nada hasta que sale el salvapantallas. */
export const IDLE_MS = 3 * 60_000
const SLIDE_MS = 9000

type Slide = { name: string; image: string; sub: string }

function slidesOf(games: Game[]): Slide[] {
  const out: Slide[] = []
  for (const g of games) {
    const images = [g.meta?.bannerUrl, ...(g.meta?.screenshots ?? []).slice(0, 2)].filter((u): u is string => !!u)
    for (const image of images) out.push({ name: g.name, image, sub: g.playSeconds ? t('{0} jugadas', formatHours(g.playSeconds)) : g.meta?.publisher ?? '' })
  }
  // Barajadas, para no ver siempre el mismo orden.
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out.slice(0, 40)
}

/**
 * Tras unos minutos sin tocar ni el mando, ni el teclado ni el ratón, pasan a pantalla completa
 * imágenes de tus juegos. Cualquier botón o tecla vuelve, sin hacer nada más.
 */
export function Screensaver({ games, enabled, blocked }: { games: Game[]; enabled: boolean; blocked: boolean }) {
  const [on, setOn] = useState(false)
  const [i, setI] = useState(0)
  const last = useRef(performance.now())
  const slides = useMemo(() => (on ? slidesOf(games) : []), [on, games])

  // Actividad de teclado y ratón (la del mando la apunta pad.ts).
  useEffect(() => {
    const bump = () => (last.current = performance.now())
    const events = ['keydown', 'mousedown', 'wheel', 'touchstart'] as const
    let mx = -1
    let my = -1
    const onMove = (e: MouseEvent) => {
      if (Math.abs(e.screenX - mx) + Math.abs(e.screenY - my) > 12) bump()
      mx = e.screenX
      my = e.screenY
    }
    events.forEach((ev) => window.addEventListener(ev, bump, true))
    window.addEventListener('mousemove', onMove, true)
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, bump, true))
      window.removeEventListener('mousemove', onMove, true)
    }
  }, [])

  // Cada pocos segundos: ¿lleva el tiempo suficiente sin uso?
  useEffect(() => {
    if (!enabled || blocked) {
      setOn(false)
      return
    }
    const t = setInterval(() => {
      const idle = performance.now() - Math.max(last.current, padActivityAt())
      const busy = !!document.querySelector('[data-pad-modal], [data-pad-trap], .ctx-menu')
      if (idle >= IDLE_MS && document.hasFocus() && !busy) setOn(true)
    }, 5000)
    return () => clearInterval(t)
  }, [enabled, blocked])

  // Despierto: la pulsación que lo cierra no llega a la página.
  useEffect(() => {
    if (!on) return
    const wake = () => {
      last.current = performance.now()
      setOn(false)
    }
    const swallow = (e: Event) => {
      e.preventDefault()
      e.stopImmediatePropagation()
      wake()
    }
    let mx = -1
    let my = -1
    const onMove = (e: MouseEvent) => {
      if (mx >= 0 && Math.abs(e.screenX - mx) + Math.abs(e.screenY - my) > 12) wake()
      mx = e.screenX
      my = e.screenY
    }
    setPadInterceptor(wake)
    for (const ev of ['keydown', 'mousedown', 'click', 'wheel'] as const) window.addEventListener(ev, swallow, true)
    window.addEventListener('mousemove', onMove, true)
    const t = setInterval(() => setI((n) => n + 1), SLIDE_MS)
    return () => {
      setPadInterceptor(null)
      for (const ev of ['keydown', 'mousedown', 'click', 'wheel'] as const) window.removeEventListener(ev, swallow, true)
      window.removeEventListener('mousemove', onMove, true)
      clearInterval(t)
    }
  }, [on])

  if (!on) return null
  const s = slides.length ? slides[i % slides.length] : null
  return (
    <div className="saver" aria-hidden="true">
      {s && (
        <div className="saver-slide" key={i}>
          <img src={thumb(s.image, 1280)} alt="" />
          <div className="saver-text">
            <b>{s.name}</b>
            {s.sub && <span>{s.sub}</span>}
          </div>
        </div>
      )}
      <div className="saver-clock">{new Date().toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}</div>
      <div className="saver-hint">{t('Pulsa cualquier botón para volver')}</div>
    </div>
  )
}
