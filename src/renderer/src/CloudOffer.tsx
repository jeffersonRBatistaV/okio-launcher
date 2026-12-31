import { locale, t } from '../../shared/i18n.ts'
import { useEffect, useRef, useState } from 'react'
import type { CloudOffer } from '../../shared/types.ts'
import { api, launchMessage, timeAgo } from './util.ts'

/**
 * Antes de jugar: hay una partida más nueva de otro PC en la nube. Usarla la baja y la restaura
 * (la de aquí queda como copia); Jugar con la de aquí la ignora en esta sesión.
 * El foco empieza en «Usar la de la nube»; B y Esc cancelan sin abrir el juego.
 */
export function CloudOfferDialog({ offer, onClose, onStatus }: { offer: CloudOffer; onClose: () => void; onStatus: (s: string) => void }) {
  const [working, setWorking] = useState<'use' | 'local' | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const busy = useRef(false)
  busy.current = !!working

  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('.actions .play')?.focus()
  }, [])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const back = () => {
      if (!busy.current) closeRef.current()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      back()
    }
    el.addEventListener('padback', back)
    el.addEventListener('keydown', onKey)
    return () => {
      el.removeEventListener('padback', back)
      el.removeEventListener('keydown', onKey)
    }
  }, [])

  async function go(choice: 'use' | 'local') {
    setWorking(choice)
    const res = await api.launch(offer.titleId, choice)
    setWorking(null)
    onClose()
    const msg = launchMessage(res, offer.name)
    if (msg) onStatus(choice === 'use' && res.ok ? t('Partida de {0} restaurada. Abriendo {1}…', offer.device, offer.name) : msg)
  }

  const when = new Date(offer.createdAt).toLocaleString(locale(), { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
  return (
    <div className="modal-back" data-pad-modal="" ref={ref} onMouseDown={(e) => e.target === e.currentTarget && !working && onClose()}>
      <div className="modal cloud-offer" role="alertdialog" aria-label={t('Partida en la nube')}>
        <h2>{t('Hay una partida más nueva en la nube')}</h2>
        <p>
          {t('{0} se guardó en {1} el {2} ({3}), después de tu última partida en este PC.', offer.name, offer.device, when, timeAgo(offer.createdAt))}
        </p>
        <p className="muted small">{t('Si la usas, la partida de este PC se guarda antes como copia, por si quieres volver a ella.')}</p>
        <div className="actions">
          <button className="play" disabled={!!working} onClick={() => go('use')}>
            {working === 'use' ? t('Descargando de la nube…') : t('Usar la de la nube')}
          </button>
          <button className="ghost" disabled={!!working} onClick={() => go('local')}>
            {t('Jugar con la de este PC')}
          </button>
          <button className="link" disabled={!!working} onClick={onClose}>
            {t('Cancelar')}
          </button>
        </div>
      </div>
    </div>
  )
}
