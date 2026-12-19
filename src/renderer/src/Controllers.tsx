import { t } from '../../shared/i18n.ts'
import { useEffect, useState } from 'react'
import { PAD_BUTTONS } from '../../shared/pad-config.ts'
import type { AppSettings } from '../../shared/types.ts'
import { PadSettings } from './PadSettings.tsx'

type PadView = { index: number; id: string; mapping: string; buttons: number[]; axes: number[]; rumble: boolean }

function read(): PadView[] {
  return [...(navigator.getGamepads?.() ?? [])]
    .filter((p): p is Gamepad => !!p && p.connected)
    .map((p, i) => ({
      index: typeof p.index === 'number' ? p.index : i,
      id: String(p.id ?? ''),
      mapping: String(p.mapping ?? ''),
      buttons: [...(p.buttons ?? [])].map((b) => b.value || (b.pressed ? 1 : 0)),
      axes: [...(p.axes ?? [])],
      rumble: !!p.vibrationActuator
    }))
}

/** Nombre legible: Chromium añade "(STANDARD GAMEPAD Vendor: … Product: …)". */
export function padName(id: string): string {
  const clean = id.replace(/\s*\((STANDARD GAMEPAD\s*)?Vendor:.*$/i, '').replace(/\s*\(.*\)\s*$/, '').trim()
  return clean || t('Mando')
}

/** Mandos conectados, con sus botones y sticks en vivo y prueba de vibración. */
export function Controllers({ onStatus, onSettings }: { onStatus: (s: string) => void; onSettings: (s: AppSettings) => void }) {
  const [pads, setPads] = useState<PadView[]>(read)
  useEffect(() => {
    let raf = 0
    const tick = () => {
      setPads(read())
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  return (
    <>
      <header className="topbar">
        <h1>{t('Mandos')}</h1>
      </header>
      <div className="settings">
        <section>
          <p>
            {t('Pulsa botones y mueve los sticks para comprobar que Okio los recibe. Okio junta todos los mandos conectados, así que cualquiera sirve para moverte. El nivel de batería no se puede leer desde aquí: Windows no se lo da a las apps.')}
          </p>
          {pads.length === 0 && <p className="muted">{t('No hay ningún mando conectado. Conéctalo y pulsa un botón: Windows a veces no lo avisa hasta entonces.')}</p>}
          {pads.map((p) => (
            <div className="pad-test" key={p.index}>
              <div className="pad-test-head">
                <div>
                  <div className="setting-name">{padName(p.id)}</div>
                  <div className="setting-sub">
                    {t('Mando')} {p.index + 1}
                    {p.mapping === 'standard' ? '' : ` ${t('· distribución no estándar: algunos botones pueden ir cambiados')}`}
                  </div>
                </div>
                {p.rumble && (
                  <button
                    className="ghost"
                    onClick={() => {
                      const g = navigator.getGamepads()[p.index]
                      void g?.vibrationActuator?.playEffect('dual-rumble', { duration: 500, strongMagnitude: 1, weakMagnitude: 0.6 }).catch(() => {})
                    }}
                  >
                    {t('Probar vibración')}
                  </button>
                )}
              </div>
              <div className="pad-buttons">
                {p.buttons.map((v, i) => (
                  <span key={i} className={`pad-btn ${v > 0.5 ? 'on' : ''}`} style={v > 0 && v < 1 ? { boxShadow: `inset 0 ${-24 * v}px 0 var(--accent)` } : undefined}>
                    {PAD_BUTTONS[i] ?? i}
                  </span>
                ))}
              </div>
              <div className="pad-sticks">
                {[0, 2].map((a) =>
                  p.axes.length > a + 1 ? (
                    <div className="stick" key={a} aria-label={a === 0 ? t('Stick izquierdo') : t('Stick derecho')}>
                      <span className="stick-dot" style={{ left: `${50 + p.axes[a] * 42}%`, top: `${50 + p.axes[a + 1] * 42}%` }} />
                      <small>{a === 0 ? t('Izquierdo') : t('Derecho')}</small>
                    </div>
                  ) : null
                )}
              </div>
            </div>
          ))}
        </section>
        <PadSettings onStatus={onStatus} onSettings={onSettings} />
      </div>
    </>
  )
}
