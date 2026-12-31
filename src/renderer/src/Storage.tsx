import { t } from '../../shared/i18n.ts'
import { useMemo, useState } from 'react'
import { storageSummary } from '../../shared/storage.ts'
import type { Game } from '../../shared/types.ts'
import { api, formatSize } from './util.ts'

/** Cuánto ocupa la biblioteca, qué juegos pesan más y qué actualizaciones viejas sobran. */
export function StoragePanel({ games, onOpen, onStatus }: { games: Game[]; onOpen: (titleId: string) => void; onStatus: (s: string) => void }) {
  const sum = useMemo(() => storageSummary(games), [games])
  const [confirm, setConfirm] = useState(false)
  const [working, setWorking] = useState(false)
  const max = sum.largest[0]?.bytes || 1

  async function clean() {
    setWorking(true)
    let removed = 0
    let failed = 0
    for (const s of sum.stale) {
      const res = await api.deleteGameFiles(s.titleId, s.files.map((f) => f.path))
      removed += res.removed
      failed += res.failed.length
    }
    setWorking(false)
    setConfirm(false)
    onStatus(
      failed
        ? t('No se pudieron mover {0} ficheros a la Papelera. Cierra Eden si está abierto e inténtalo de nuevo.', failed)
        : t('{0} actualizaciones antiguas movidas a la Papelera', removed)
    )
  }

  return (
    <div className="stats storage">
      <div className="stat-tiles">
        <div className="stat">
          <span>{t('Tu biblioteca ocupa')}</span>
          <b>{formatSize(sum.totalBytes)}</b>
          <small>{t('{0} juegos', games.length)}</small>
        </div>
        <div className="stat">
          <span>{t('Actualizaciones que sobran')}</span>
          <b>{sum.staleBytes ? formatSize(sum.staleBytes) : '0'}</b>
          <small>{sum.stale.length ? t('en {0} juegos', sum.stale.length) : t('Nada que limpiar')}</small>
        </div>
      </div>
      <div className="stats-cols">
        <div>
          <h3>{t('Lo que más ocupa')}</h3>
          <ol className="size-list">
            {sum.largest.map((g) => (
              <li key={g.titleId}>
                <button className="size-name" onClick={() => onOpen(g.titleId)}>
                  {g.name}
                </button>
                <span className="session-bar" style={{ width: `${Math.max(3, (g.bytes / max) * 100)}%` }} />
                <b>{formatSize(g.bytes)}</b>
              </li>
            ))}
          </ol>
        </div>
        <div>
          <h3>{t('Actualizaciones antiguas')}</h3>
          {sum.stale.length === 0 ? (
            <p className="muted small">{t('Cada juego tiene solo su actualización más nueva. Eden no necesita las anteriores.')}</p>
          ) : (
            <>
              <p className="muted small">{t('Eden solo usa la actualización más nueva de cada juego; las anteriores se pueden borrar.')}</p>
              <ul className="top-list">
                {sum.stale.slice(0, 6).map((s) => (
                  <li key={s.titleId}>
                    <span>{s.name}</span>
                    <b>{formatSize(s.bytes)}</b>
                  </li>
                ))}
              </ul>
              {sum.stale.length > 6 && <p className="muted small">{t('y {0} más', sum.stale.length - 6)}</p>}
              {confirm ? (
                <div className="confirm" role="alertdialog" aria-label={t('Confirmar limpieza')}>
                  <p>
                    {t('Se moverán {0} ficheros ({1}) a la Papelera de reciclaje. Podrás recuperarlos desde ahí.', sum.stale.reduce((n, s) => n + s.files.length, 0), formatSize(sum.staleBytes))}
                  </p>
                  <div className="actions">
                    <button className="play danger" disabled={working} onClick={clean}>
                      {working ? t('Moviendo…') : t('Mover a la Papelera')}
                    </button>
                    <button className="ghost" disabled={working} onClick={() => setConfirm(false)}>
                      {t('Cancelar')}
                    </button>
                  </div>
                </div>
              ) : (
                <button className="ghost" onClick={() => setConfirm(true)}>
                  {t('Liberar {0}', formatSize(sum.staleBytes))}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
