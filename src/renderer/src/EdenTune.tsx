import { t } from '../../shared/i18n.ts'
import { useEffect, useRef, useState } from 'react'
import { tuneHelp, tuneName, tuneValue, type EdenTunePlan, type TuneReason } from '../../shared/eden-tune.ts'
import { api } from './util.ts'

/**
 * Vista previa de la configuración recomendada de Eden: qué cambia y qué se nota. Nada se escribe
 * hasta pulsar «Aplicar». Sale desde Ajustes, al instalar Eden o al cambiar de gráfica.
 */
export function EdenTuneDialog({ reason, onClose, onStatus }: { reason: TuneReason | null; onClose: () => void; onStatus: (s: string) => void }) {
  const [plan, setPlan] = useState<EdenTunePlan | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const busy = useRef(false)
  busy.current = working

  useEffect(() => {
    api.edenTune().then(setPlan, (e) => setError(String(e)))
  }, [])
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('.actions button:not(:disabled)')?.focus()
  }, [plan])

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

  async function go(undo: boolean) {
    setWorking(true)
    setError(null)
    const res = await (undo ? api.edenTuneUndo() : api.edenTuneApply()).catch((e) => ({ ok: false, error: String(e) }))
    setWorking(false)
    if (!res.ok) return setError(res.error ?? t('No se pudo cambiar la configuración de Eden'))
    onStatus(undo ? t('Eden vuelve a tener la configuración de antes') : t('Eden ya tiene la configuración recomendada'))
    onClose()
  }

  const problem = error ?? plan?.error
  const rows = plan?.error ? [] : (plan?.rows ?? [])
  return (
    <div className="modal-back" data-pad-modal="" ref={ref} onMouseDown={(e) => e.target === e.currentTarget && !working && onClose()}>
      <div className="modal eden-tune" role="dialog" aria-label={t('Optimizar Eden')}>
        <h2>{t('Optimizar Eden')}</h2>
        {reason === 'installed' && <p>{t('Eden está instalado. Okio puede ajustarlo a tu PC antes de jugar.')}</p>}
        {reason === 'gpu' && <p>{t('Tu PC tiene otra tarjeta gráfica. Estos son los ajustes recomendados para ella.')}</p>}
        {!plan && !problem && <p className="muted">{t('Mirando tu PC…')}</p>}
        {plan?.gpu && <p className="muted">{t('Recomendado para {0}, dando prioridad a que los juegos vayan fluidos.', plan.gpu)}</p>}
        {problem && <p className="error">{problem}</p>}
        {plan && !plan.error && rows.length === 0 && <p>{t('Eden ya tiene la configuración recomendada para tu PC.')}</p>}
        {rows.length > 0 && (
          <ul className="tune-rows">
            {rows.map((r) => (
              <li key={r.key}>
                <div>
                  <b>{tuneName(r.key)}</b>
                  <span className="muted small">{tuneHelp(r.key)}</span>
                </div>
                <div className="tune-change">
                  <span className="muted">{tuneValue(r.key, r.from)}</span>
                  <span aria-hidden="true">→</span>
                  <b>{tuneValue(r.key, r.to)}</b>
                </div>
              </li>
            ))}
          </ul>
        )}
        {rows.length > 0 && <p className="muted small">{t('Es una recomendación: cada juego es distinto. Puedes deshacerlo cuando quieras en Ajustes.')}</p>}
        <div className="actions">
          {rows.length > 0 && (
            <button className="play" disabled={working} onClick={() => go(false)}>
              {t('Aplicar')}
            </button>
          )}
          <button className="ghost" disabled={working} onClick={onClose}>
            {rows.length > 0 ? t('Ahora no') : t('Cerrar')}
          </button>
          {plan?.canUndo && !reason && (
            <button className="link" disabled={working} onClick={() => go(true)}>
              {t('Deshacer lo que cambió Okio')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
