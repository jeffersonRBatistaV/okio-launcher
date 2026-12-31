import { t } from '../../shared/i18n.ts'
import { useEffect, useRef, useState } from 'react'
import type { PowerAction } from '../../shared/types.ts'
import { api } from './util.ts'

const ASK: Record<'restart' | 'shutdown', { title: string; button: string }> = {
  restart: { title: t('¿Reiniciar el PC?'), button: t('Reiniciar') },
  shutdown: { title: t('¿Apagar el PC?'), button: t('Apagar') }
}

/**
 * Menú de energía, como en una consola: suspender, reiniciar o apagar el PC, o cerrar Okio.
 * Reiniciar y apagar piden confirmación. Se maneja con el mando (B cierra) y con el teclado (Esc).
 */
export function PowerMenu({ onClose, onError, playing }: { onClose: () => void; onError: (msg: string) => void; playing: string | null }) {
  const [ask, setAsk] = useState<'restart' | 'shutdown' | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    const el = ref.current
    if (!el) return
    // Al confirmar, el foco empieza en Cancelar: dos pulsaciones seguidas de A no apagan el PC.
    el.querySelector<HTMLButtonElement>(ask ? '.actions .ghost' : 'button')?.focus()
  }, [ask])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const back = () => {
      if (ask) setAsk(null)
      else closeRef.current()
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
  }, [ask])

  const run = (a: PowerAction) => {
    onClose()
    void api.power(a).then((err) => err && onError(err), () => onError(t('No se ha podido hablar con Windows.')))
  }

  return (
    <div className="modal-back" data-pad-modal="" ref={ref} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal power" role="dialog" aria-label={t('Energía')}>
        {ask ? (
          <>
            <h2>{ASK[ask].title}</h2>
            <p className="muted">
              {t('Se cerrarán todos los programas abiertos')}{playing ? t(', también {0}', playing) : ''}{t('. Lo que no esté guardado se perderá.')}
            </p>
            <div className="actions">
              <button className="play danger" onClick={() => run(ask)}>
                {ASK[ask].button}
              </button>
              <button className="ghost" onClick={() => setAsk(null)}>
                {t('Cancelar')}
              </button>
            </div>
          </>
        ) : (
          <>
            <h2>{t('Energía')}</h2>
            <div className="power-list">
              <button className="power-item" onClick={() => run('sleep')}>
                <b>{t('Suspender')}</b>
                <span>{t('El PC se queda en reposo; vuelve donde lo dejaste.')}</span>
              </button>
              <button className="power-item" onClick={() => setAsk('restart')}>
                <b>{t('Reiniciar')}</b>
                <span>{t('Cierra todo y vuelve a arrancar el PC.')}</span>
              </button>
              <button className="power-item" onClick={() => setAsk('shutdown')}>
                <b>{t('Apagar')}</b>
                <span>{t('Cierra todo y apaga el PC.')}</span>
              </button>
              <button
                className="power-item"
                onClick={() => {
                  onClose()
                  void api.closeWindow()
                }}
              >
                <b>{t('Cerrar Okio')}</b>
                <span>{t('Okio sigue en la bandeja del sistema.')}</span>
              </button>
            </div>
            <button className="link" onClick={onClose}>
              {t('Cancelar')}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
