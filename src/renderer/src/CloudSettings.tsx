import { t } from '../../shared/i18n.ts'
import { useEffect, useState } from 'react'
import type { AppSettings, CloudFolder } from '../../shared/types.ts'
import { api } from './util.ts'

/**
 * Ajustes → Partidas en la nube: las copias de las partidas van a la carpeta de OneDrive,
 * Google Drive u otra, y así se pueden usar desde otro PC con Okio.
 */
export function CloudSavesSection({ s, setS }: { s: AppSettings | null; setS: (s: AppSettings) => void }) {
  const [clouds, setClouds] = useState<CloudFolder[] | null>(null)
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null)
  const [moving, setMoving] = useState(false)
  useEffect(() => {
    api.cloudDetect().then(setClouds)
  }, [])

  const current = s?.cloudSaves ?? null
  const choose = async (target: CloudFolder | 'pick' | null) => {
    setMsg(null)
    const next = await api.setCloudSaves(target)
    setS(next)
    if (next.cloudSaves && next.cloudSaves.path !== current?.path)
      setMsg({ text: t('Las copias nuevas irán a {0}. Si ya tenías copias en este PC, puedes moverlas también.', next.cloudSaves.label) })
  }

  return (
    <section>
      <h2>{t('Partidas en la nube')}</h2>
      <div className="setting">
        <div>
          <div className="setting-name">
            {current ? current.label : t('Solo en este PC')}
            {current && !current.available && <span className="tag warn">{t('No disponible')}</span>}
          </div>
          {current && (
            <div className="setting-sub path" title={current.path}>
              <bdi>{current.path}</bdi>
            </div>
          )}
          <div className="setting-sub">
            {current
              ? current.available
                ? t('Las copias de tus partidas se guardan aquí y {0} las sincroniza. En otro PC con Okio, elige la misma nube: antes de jugar te avisará si hay una partida más nueva.', current.label)
                : t('No encuentro esta carpeta: ¿está abierto {0}? Mientras tanto, las copias se guardan en este PC.', current.label)
              : t('Guarda las copias de tus partidas en OneDrive o Google Drive para seguir jugando en otro PC. Necesitas su aplicación de escritorio; Okio no pide tu cuenta.')}
          </div>
          {s?.deviceName && <div className="setting-sub muted">{t('Este PC aparece como «{0}».', s.deviceName)}</div>}
          {msg && <div className={`setting-sub ${msg.error ? 'error' : ''}`}>{msg.text}</div>}
        </div>
      </div>
      <div className="setting-actions">
        {clouds?.map((c) => (
          <button key={c.path} className={`ghost ${current?.path === c.path ? 'active' : ''}`} aria-pressed={current?.path === c.path} title={c.path} onClick={() => choose(c)}>
            {c.label}
          </button>
        ))}
        {clouds && clouds.length === 0 && <span className="muted small">{t('No encuentro OneDrive ni Google Drive en este PC.')}</span>}
        <button className="ghost" onClick={() => choose('pick')}>
          {t('Otra carpeta…')}
        </button>
        {current && (
          <>
            <button
              className="ghost"
              disabled={moving || !current.available}
              onClick={async () => {
                setMoving(true)
                const res = await api.cloudMigrate()
                setMoving(false)
                setMsg(
                  res.error
                    ? { text: t('No se pudo copiar: {0}', res.error), error: true }
                    : { text: res.copied ? t('{0} copias movidas a {1}', res.copied, current.label) : t('No había copias nuevas que mover') }
                )
              }}
            >
              {moving ? t('Copiando…') : t('Mover copias de este PC')}
            </button>
            <button className="link" onClick={() => choose(null)}>
              {t('Dejar de usar la nube')}
            </button>
          </>
        )}
      </div>
    </section>
  )
}
