import { t } from '../../shared/i18n.ts'
import { useEffect, useState } from 'react'
import type { AddonMeta, AddonSource, DownloadProgress, LibraryState } from '../../shared/types.ts'
import { Description, Facts, Hero, Screenshots, SourceList } from './components.tsx'
import { api, formatDate, launchMessage, thumb } from './util.ts'
import { gameDeleteTarget, useGameDeletion } from './DeleteGame.tsx'

/** Ficha de un elemento de un addon (p. ej. un juego homebrew). */
export function AddonDetail({
  source,
  initial,
  edenExe,
  lib,
  onBack,
  backLabel = t('Descubrir'),
  onStatus,
  progress
}: {
  backLabel?: string
  source: string
  initial: AddonMeta
  edenExe: string | null
  lib: LibraryState | null
  onBack: () => void
  onStatus: (s: string) => void
  progress: Record<string, DownloadProgress>
}) {
  const [meta, setMeta] = useState<AddonMeta>(initial)
  const [sources, setSources] = useState<{ addon: string; addonName: string; sources: AddonSource[] }[] | null>(null)
  const [installedKey, setInstalledKey] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { deleteGame, deleteDialog } = useGameDeletion(onStatus)

  const type = meta.type ?? initial.type
  useEffect(() => {
    let live = true
    api
      .addonMeta(source, initial.id, initial.type)
      .then((m) => live && m && setMeta(m))
      .catch(() => {})
    api.installedKey(source, initial.id).then((k) => live && setInstalledKey(k))
    return () => {
      live = false
    }
  }, [source, initial.id, initial.type])

  useEffect(() => {
    let live = true
    setSources(null)
    setError(null)
    api
      .addonSources(source, initial.id, type)
      .then((s) => live && setSources(s))
      .catch((err) => live && setError(String(err)))
    return () => {
      live = false
    }
  }, [source, initial.id, type])

  useEffect(() => {
    if (installedKey && lib && !lib.games.some((g) => g.titleId === installedKey)) setInstalledKey(null)
  }, [installedKey, lib])

  async function play() {
    if (!installedKey) return
    const res = await api.launch(installedKey)
    const msg = launchMessage(res, meta.name)
    if (msg) onStatus(msg)
  }


  return (
    <article className="detail">
      <Hero background={meta.background} onBack={onBack} backLabel={backLabel}>
        <div className="hero-title">
          {meta.poster && <img className="hero-icon" src={thumb(meta.poster)} alt="" />}
          <h1>{meta.name}</h1>
        </div>
        {meta.genres?.length ? <div className="publisher">{meta.genres.join(', ')}</div> : null}
        <Facts
          items={[
            meta.author && t('Por {0}', meta.author),
            meta.version && t('Versión {0}', meta.version),
            meta.releaseDate && t('Actualizado el {0}', formatDate(meta.releaseDate)),
            meta.license && t('Licencia {0}', meta.license)
          ]}
        />
        <div className="actions">
          {installedKey && (
            <button className="play" disabled={!edenExe} onClick={play}>
              {t('Jugar')}
            </button>
          )}
          {installedKey && (
            <button
              className="ghost danger"
              onClick={() => {
                const key = installedKey
                const game = lib?.games.find((g) => g.titleId === key)
                deleteGame(game ? gameDeleteTarget(game) : { titleId: key, name: meta.name, files: null }, undefined, (whole) => {
                  if (whole) setInstalledKey(null)
                })
              }}
            >
              {t('Eliminar')}
            </button>
          )}
        </div>
      </Hero>
      {deleteDialog}

      <div className="detail-body">
        {meta.description && <Description text={meta.description} />}
        {meta.screenshots && meta.screenshots.length > 1 && <Screenshots urls={meta.screenshots.slice(1)} />}

        <h2>{installedKey ? t('Volver a descargar') : t('Descargar')}</h2>
        {error ? (
          <p className="error">{t('No se pudieron cargar las fuentes:')} {error}</p>
        ) : !sources ? (
          <p className="muted">{t('Buscando fuentes…')}</p>
        ) : sources.length === 0 ? (
          <p className="muted">{t('Este addon no ofrece descargas para este elemento.')}</p>
        ) : (
          <SourceList
            groups={sources}
            meta={meta}
            progress={progress}
            onQueued={() => onStatus(t('{0} añadido a Descargas', meta.name))}
            onDownloaded={(key) => {
              if (key) setInstalledKey(key)
              onStatus(t('{0} descargado. Ya está en tu biblioteca.', meta.name))
            }}
          />
        )}
      </div>
    </article>
  )
}
