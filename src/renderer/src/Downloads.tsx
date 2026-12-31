import { t } from '../../shared/i18n.ts'
import { useState } from 'react'
import type { DownloadProgress } from '../../shared/types.ts'
import { EmptyState, Facts, GeneratedArt, ICONS, isRunning } from './components.tsx'
import { api, formatSize, launchMessage, thumb } from './util.ts'
import { remainingText, STALLED_SPEED } from './eta.ts'
import { useGameDeletion } from './DeleteGame.tsx'

const ORDER: Record<string, number> = { downloading: 0, extracting: 0, queued: 1, paused: 2, error: 3, done: 4 }

function stateText(p: DownloadProgress): string {
  switch (p.state) {
    case 'queued':
      return t('En cola')
    case 'paused':
      return t('En pausa')
    case 'extracting':
      return t('Extrayendo…')
    case 'done':
      return t('Terminada')
    case 'error':
      return 'Error'
    default:
      if (p.detail) return p.detail
      return p.total ? `${Math.floor((p.received / p.total) * 100)} %` : t('Descargando')
  }
}

/** Portada de la descarga; si no hay o no carga, la portada generada con su color. */
function DownloadArt({ p }: { p: DownloadProgress }) {
  const [broken, setBroken] = useState(false)
  return (
    <div className="download-art">
      {p.poster && !broken ? <img src={thumb(p.poster, 120)} alt="" onError={() => setBroken(true)} /> : <GeneratedArt name={p.name} />}
    </div>
  )
}

export function Downloads({
  progress,
  onStatus,
  onExplore
}: {
  progress: Record<string, DownloadProgress>
  onStatus: (s: string) => void
  onExplore: () => void
}) {
  // Las activas arriba; dentro de cada grupo, en el orden de la cola.
  const list = Object.values(progress)
    .map((p, i) => ({ p, i }))
    .sort((a, b) => (ORDER[a.p.state] ?? 9) - (ORDER[b.p.state] ?? 9) || a.i - b.i)
    .map((x) => x.p)
  const hasDone = list.some((p) => p.state === 'done')
  const { deleteGame, deleteDialog } = useGameDeletion(onStatus)
  const failed = list.filter((p) => p.state === 'error')

  async function cancel(p: DownloadProgress) {
    await api.cancelDownload(p.key)
    onStatus(t('Descarga de {0} cancelada', p.name))
  }

  return (
    <>
      <header className="topbar">
        <h1>{t('Descargas')}</h1>
        {failed.length > 1 && (
          <button className="ghost" onClick={() => failed.forEach((p) => void api.resumeDownload(p.key))}>
            {t('Reintentar todas')}
          </button>
        )}
        {hasDone && (
          <button className="ghost" onClick={() => api.clearDownloads()}>
            {t('Quitar terminadas')}
          </button>
        )}
        <button className="ghost" onClick={() => api.openFolder('downloads')}>
          {t('Abrir carpeta')}
        </button>
      </header>

      {list.length === 0 ? (
        <EmptyState icon={ICONS.download} title={t('No hay descargas')} action={{ label: t('Explorar homebrew'), onClick: onExplore }}>
          {t('Lo que descargues desde la Tienda aparece aquí. Se bajan de dos en dos, puedes pausarlas o cancelarlas, y si cierras Okio a medias siguen donde se quedaron.')}
        </EmptyState>
      ) : (
        <div className="downloads-page">
          {list.map((p) => {
            const pct = p.total ? Math.min(100, (p.received / p.total) * 100) : 0
            return (
              <div className={`download ${p.state}`} key={p.key}>
                <DownloadArt p={p} />
                <div className="download-main">
                  <div className="download-head">
                    <span className="source-name">{p.name}</span>
                    <span className="download-state">{stateText(p)}</span>
                  </div>
                  <Facts
                    className="source-sub"
                    items={[
                      p.fileName && <span title={p.fileName}>{p.fileName}</span>,
                      p.state === 'done'
                        ? formatSize(p.total || p.received)
                        : p.total
                          ? p.received
                            ? t('{0} de {1}', formatSize(p.received), formatSize(p.total))
                            : formatSize(p.total)
                          : p.received
                            ? formatSize(p.received)
                            : null,
                      p.state === 'downloading' && p.speed >= STALLED_SPEED && `${formatSize(p.speed)}/s`,
                      p.state === 'downloading' && remainingText(p),
                      p.torrent && p.state === 'downloading' && !p.detail && `${p.peers ?? 0} ${p.peers === 1 ? 'peer' : 'peers'}`
                    ]}
                  />
                  {p.state !== 'done' && (
                    <div className="download-bar">
                      <span style={{ width: `${pct}%` }} />
                    </div>
                  )}
                  {p.state === 'error' && p.error && <div className="error small">{p.error}</div>}
                </div>
                <div className="download-actions">
                  {p.state === 'done' && p.homebrewKey && (
                    <button
                      className="play"
                      data-sound="play"
                      onClick={async () => {
                        const res = await api.launch(p.homebrewKey!)
                        const msg = launchMessage(res, p.name)
                        if (msg) onStatus(msg)
                      }}
                    >
                      {t('Jugar')}
                    </button>
                  )}
                  {p.state === 'done' && p.homebrewKey && (
                    <button
                      className="ghost danger"
                      onClick={() =>
                        deleteGame({
                          titleId: p.homebrewKey!,
                          name: p.name,
                          files: [
                            {
                              path: p.fileName,
                              fileName: p.fileName,
                              titleId: p.homebrewKey!,
                              kind: 'base',
                              version: null,
                              size: p.total || p.received
                            }
                          ]
                        })
                      }
                    >
                      {t('Eliminar')}
                    </button>
                  )}
                  {p.pausable && (p.state === 'downloading' || p.state === 'queued') && (
                    <button className="ghost" onClick={() => api.pauseDownload(p.key)}>
                      {t('Pausar')}
                    </button>
                  )}
                  {p.pausable && (p.state === 'paused' || p.state === 'error') && (
                    <button className="ghost" onClick={() => api.resumeDownload(p.key)}>
                      {p.state === 'error' ? t('Reintentar') : t('Reanudar')}
                    </button>
                  )}
                  {p.pausable && (isRunning(p) || p.state === 'paused' || p.state === 'error') && p.state !== 'extracting' && (
                    <button className="ghost" onClick={() => cancel(p)}>
                      {t('Cancelar')}
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
      {deleteDialog}
    </>
  )
}
