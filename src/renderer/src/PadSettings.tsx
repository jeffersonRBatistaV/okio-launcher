import { t } from '../../shared/i18n.ts'
import { useEffect, useState } from 'react'
import {
  assignButton,
  defaultPadConfig,
  holdText,
  isAssignable,
  PAD_ACTIONS,
  PAD_BUTTONS,
  STOP_BUTTONS,
  STOP_HOLDS,
  type PadAction,
  type PadConfig
} from '../../shared/pad-config.ts'
import type { AppSettings } from '../../shared/types.ts'
import { setPadCapture } from './pad.ts'
import { api } from './util.ts'

/** Tiempo para pulsar el botón nuevo antes de dejarlo como estaba. */
const CAPTURE_MS = 6000

/** Qué hace cada botón del mando en Okio y con qué combo se cierra un juego. */
export function PadSettings({ onStatus, onSettings }: { onStatus: (s: string) => void; onSettings: (s: AppSettings) => void }) {
  const [s, setS] = useState<AppSettings | null>(null)
  const [waiting, setWaiting] = useState<PadAction | null>(null)

  useEffect(() => {
    api.getSettings().then(setS)
  }, [])

  function apply(next: AppSettings) {
    setS(next)
    onSettings(next)
  }
  const save = async (config: PadConfig) => apply(await api.setPadConfig(config))

  // Esperando un botón: la siguiente pulsación del mando es la elección y no hace nada más.
  useEffect(() => {
    if (!waiting || !s) return
    const stop = () => setWaiting(null)
    setPadCapture((button) => {
      if (!isAssignable(button)) {
        onStatus(t('La cruceta y el botón de guía no se pueden cambiar. Pulsa otro.'))
        return
      }
      stop()
      void save({ ...s.pad, map: assignButton(s.pad.map, waiting, button) })
    })
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      stop()
    }
    window.addEventListener('keydown', onKey, true)
    const timer = setTimeout(stop, CAPTURE_MS)
    return () => {
      setPadCapture(null)
      window.removeEventListener('keydown', onKey, true)
      clearTimeout(timer)
    }
  }, [waiting, s])

  if (!s) return null
  const { pad } = s

  function setStop(i: 0 | 1, button: number) {
    const stop: [number, number] = [...pad.stop]
    // Si es el mismo botón que el otro, se intercambian.
    if (stop[1 - i] === button) stop[1 - i] = stop[i]
    stop[i] = button
    void save({ ...pad, stop })
  }

  return (
    <>
      <section>
        <h2>{t('Cerrar el juego con el mando')}</h2>
        <label className="setting toggle">
          <div>
            <div className="setting-name">{t('Combo para cerrar el juego')}</div>
            <div className="setting-sub">
              {t('Con un juego abierto, mantén los dos botones a la vez y Okio te preguntará si quieres cerrarlo. También vale Ctrl+Alt+Q.')}
            </div>
          </div>
          <input type="checkbox" checked={s.stopShortcut} onChange={async (e) => apply(await api.setStopShortcut(e.target.checked))} />
        </label>
        <div className="setting">
          <div>
            <div className="setting-name">{t('Botones')}</div>
            <div className="setting-sub">
              {t('Ahora: mantén')} {PAD_BUTTONS[pad.stop[0]]} + {PAD_BUTTONS[pad.stop[1]]} {t('durante')} {holdText(pad.stopHoldMs)}.
            </div>
          </div>
          <div className="setting-actions-inline">
            {([0, 1] as const).map((i) => (
              <select
                key={i}
                className="select"
                aria-label={i === 0 ? t('Primer botón') : t('Segundo botón')}
                value={pad.stop[i]}
                onChange={(e) => setStop(i, Number(e.target.value))}
              >
                {STOP_BUTTONS.map((b) => (
                  <option key={b} value={b}>
                    {PAD_BUTTONS[b]}
                  </option>
                ))}
              </select>
            ))}
            <select
              className="select"
              aria-label={t('Cuánto tiempo mantenerlos')}
              value={pad.stopHoldMs}
              onChange={(e) => void save({ ...pad, stopHoldMs: Number(e.target.value) })}
            >
              {STOP_HOLDS.map((ms) => (
                <option key={ms} value={ms}>
                  {holdText(ms)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      <section>
        <h2>{t('Botones en Okio')}</h2>
        <p>{t('Solo cambian cómo te mueves por Okio. Los nombres son los de un mando de Xbox: en otros mandos cuenta la posición del botón.')}</p>
        {PAD_ACTIONS.map((a) => (
          <div className="setting" key={a.id}>
            <div className="setting-name">{a.label}</div>
            <div className="setting-actions-inline">
              <button className={`ghost ${waiting === a.id ? 'active' : ''}`} onClick={() => setWaiting(a.id)}>
                {waiting === a.id ? t('Pulsa un botón del mando…') : t('{0} · Cambiar', PAD_BUTTONS[pad.map[a.id]])}
              </button>
            </div>
          </div>
        ))}
        <button className="ghost" onClick={() => void save(defaultPadConfig()).then(() => onStatus(t('Botones como venían de fábrica')))}>
          {t('Volver a los de fábrica')}
        </button>
      </section>

      <section>
        <h2>{t('Controles dentro de los juegos')}</h2>
        <div className="setting">
          <div className="setting-sub">{t('Los botones con los que juegas se configuran en Eden: Emulación → Configurar → Controles.')}</div>
          <div className="setting-actions-inline">
            <button
              className="ghost"
              onClick={async () => {
                const r = await api.openEden()
                if (!r.ok) onStatus(r.error ?? t('No se pudo abrir Eden'))
              }}
            >
              {t('Abrir Eden')}
            </button>
          </div>
        </div>
      </section>
    </>
  )
}
