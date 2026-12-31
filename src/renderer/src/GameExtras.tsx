import { locale, t } from '../../shared/i18n.ts'
import { useEffect, useState } from 'react'
import type { Collection, Game, GameExtras } from '../../shared/types.ts'
import { Screenshots } from './components.tsx'
import { api, formatSize, timeAgo } from './util.ts'

const REASON: Record<string, string> = { auto: t('Al cerrar el juego'), manual: t('Hecha por ti'), restore: t('Antes de restaurar') }

function fullDate(ms: number): string {
  return new Date(ms).toLocaleString(locale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/** Datos de Eden de un juego (partidas, copias, mods, capturas); se recargan al cerrar el juego. */
export function useGameExtras(titleId: string, enabled: boolean, version: number): [GameExtras | null, (e: GameExtras) => void] {
  const [extras, setExtras] = useState<GameExtras | null>(null)
  useEffect(() => {
    if (!enabled) return
    let live = true
    api.gameExtras(titleId).then((e) => live && setExtras(e))
    return () => {
      live = false
    }
  }, [titleId, enabled, version])
  return [extras, setExtras]
}

/** Favorito y colecciones de un juego, como chips que se marcan y desmarcan. */
export function CollectionsPanel({
  titleId,
  collections,
  onStatus,
  onClose
}: {
  titleId: string
  collections: Collection[]
  onStatus: (s: string) => void
  onClose: () => void
}) {
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)
  const own = collections.filter((c) => c.id !== 'fav')
  return (
    <div className="panel" role="group" aria-label={t('Colecciones')}>
      <div className="panel-head">
        <h3>{t('Colecciones')}</h3>
        <button className="link" onClick={onClose}>
          {t('Cerrar')}
        </button>
      </div>
      <div className="chips-wrap">
        {own.map((c) => {
          const on = c.titleIds.includes(titleId)
          return (
            <button key={c.id} className={`chip ${on ? 'active' : ''}`} aria-pressed={on} onClick={() => api.toggleCollection(c.id, titleId)}>
              {on ? '✓ ' : ''}
              {c.name}
            </button>
          )
        })}
        {!creating && (
          <button className="chip" onClick={() => setCreating(true)}>
            {t('+ Nueva colección')}
          </button>
        )}
      </div>
      {own.length === 0 && !creating && <p className="muted small">{t('Agrupa tus juegos como quieras: «Para jugar en pareja», «Pendientes»… Salen en Inicio y en Biblioteca.')}</p>}
      {creating && (
        <form
          className="inline-form"
          onSubmit={async (e) => {
            e.preventDefault()
            const n = name.trim()
            if (!n) return
            const before = collections.length
            const lib = await api.createCollection(n, titleId)
            onStatus(lib.collections.length > before ? t('Añadido a «{0}»', n) : t('Ya tienes una colección llamada «{0}»', n))
            setName('')
            setCreating(false)
          }}
        >
          <input className="search" autoFocus maxLength={40} placeholder={t('Nombre de la colección')} aria-label={t('Nombre de la colección')} value={name} onChange={(e) => setName(e.target.value)} />
          <button className="ghost" type="submit" disabled={!name.trim()}>
            {t('Crear')}
          </button>
          <button className="link" type="button" onClick={() => setCreating(false)}>
            {t('Cancelar')}
          </button>
        </form>
      )}
    </div>
  )
}

/** Cambiar el nombre y la portada de un juego (cuando el catálogo no lo reconoce o no te gusta la suya). */
export function EditPanel({
  game,
  extras,
  onStatus,
  onClose
}: {
  game: Game
  extras: GameExtras | null
  onStatus: (s: string) => void
  onClose: () => void
}) {
  const [name, setName] = useState(game.custom?.name ?? game.name)
  const lastShot = extras?.shots[0]
  return (
    <div className="panel" role="group" aria-label={t('Editar ficha')}>
      <div className="panel-head">
        <h3>{t('Editar ficha')}</h3>
        <button className="link" onClick={onClose}>
          {t('Cerrar')}
        </button>
      </div>
      <form
        className="inline-form"
        onSubmit={async (e) => {
          e.preventDefault()
          await api.setCustomName(game.titleId, name.trim() || null)
          onStatus(name.trim() ? t('Nombre cambiado') : t('Nombre original'))
        }}
      >
        <input className="search" maxLength={80} placeholder={t('Nombre')} aria-label={t('Nombre del juego')} value={name} onChange={(e) => setName(e.target.value)} />
        <button className="ghost" type="submit">
          {t('Guardar nombre')}
        </button>
        {game.custom?.name && (
          <button
            className="link"
            type="button"
            onClick={async () => {
              const lib = await api.setCustomName(game.titleId, null)
              setName(lib.games.find((g) => g.titleId === game.titleId)?.name ?? '')
              onStatus(t('Nombre original'))
            }}
          >
            {t('Volver al original')}
          </button>
        )}
      </form>
      <div className="actions wrap">
        <button
          className="ghost"
          onClick={async () => {
            const before = game.custom?.cover
            const lib = await api.setCustomCover(game.titleId, 'file')
            if (lib.games.find((g) => g.titleId === game.titleId)?.custom?.cover !== before) onStatus(t('Portada cambiada'))
          }}
        >
          {t('Elegir imagen…')}
        </button>
        {lastShot && (
          <button
            className="ghost"
            onClick={async () => {
              await api.setCustomCover(game.titleId, `shot:${lastShot.file}`)
              onStatus(t('Tu última captura es ahora la portada'))
            }}
          >
            {t('Usar mi última captura')}
          </button>
        )}
        {game.custom?.cover && (
          <button
            className="link"
            onClick={async () => {
              await api.setCustomCover(game.titleId, null)
              onStatus(t('Portada original'))
            }}
          >
            {t('Quitar portada propia')}
          </button>
        )}
      </div>
    </div>
  )
}

/** Partida guardada: copias automáticas al cerrar el juego, copia manual y restaurar. */
export function SavesSection({
  titleId,
  extras,
  setExtras,
  playing,
  onStatus
}: {
  titleId: string
  extras: GameExtras
  setExtras: (e: GameExtras) => void
  playing: boolean
  onStatus: (s: string) => void
}) {
  const [working, setWorking] = useState(false)
  const [confirm, setConfirm] = useState<string | null>(null)
  if (!extras.hasSave && !extras.backups.length) return null
  return (
    <section className="extras">
      <div className="files-head">
        <h2>{t('Partida guardada')}</h2>
        <div className="actions">
          <button
            className="ghost"
            disabled={working || !extras.hasSave}
            onClick={async () => {
              setWorking(true)
              const res = await api.backupSave(titleId)
              setWorking(false)
              setExtras(res.extras)
              onStatus(res.ok ? t('Copia de la partida hecha') : t('No se pudo copiar: {0}', res.error))
            }}
          >
            {working ? t('Copiando…') : t('Hacer copia ahora')}
          </button>
          <button className="link" onClick={() => api.openGameFolder(titleId, 'backups')}>
            {t('Abrir carpeta')}
          </button>
        </div>
      </div>
      <p className="muted small">{t('Okio copia tu partida cada vez que cierras el juego y guarda las 10 últimas. Las copias que haces tú no se borran solas.')}</p>
      {extras.cloud && <p className="muted small">☁ {t('Las copias están en {0} y se comparten con tus otros PC.', extras.cloud)}</p>}
      {extras.backups.length === 0 ? (
        <p className="muted">{t('Aún no hay copias. La primera se hará al cerrar el juego.')}</p>
      ) : (
        <ul className="backup-list">
          {extras.backups.map((b) => (
            <li key={b.id}>
              <div>
                <b>{fullDate(b.createdAt)}</b>
                <span className="muted small">
                  {REASON[b.reason]} · {formatSize(b.size)} · {timeAgo(b.createdAt)}
                  {b.device && extras.cloud && ` · ☁ ${b.device}`}
                </span>
              </div>
              {confirm === b.id ? (
                <div className="actions">
                  <button
                    className="play danger"
                    disabled={working}
                    onClick={async () => {
                      setWorking(true)
                      const res = await api.restoreSave(titleId, b.id)
                      setWorking(false)
                      setConfirm(null)
                      setExtras(res.extras)
                      onStatus(res.ok ? t('Partida restaurada. La que había quedó guardada como copia.') : t('No se pudo restaurar: {0}', res.error))
                    }}
                  >
                    {t('Sí, restaurar')}
                  </button>
                  <button className="ghost" onClick={() => setConfirm(null)}>
                    {t('Cancelar')}
                  </button>
                </div>
              ) : (
                <div className="actions">
                  <button className="ghost" disabled={playing} title={playing ? t('Cierra el juego para restaurar') : undefined} onClick={() => setConfirm(b.id)}>
                    {t('Restaurar')}
                  </button>
                  <button
                    className="link"
                    onClick={async () => {
                      setExtras(await api.deleteBackup(titleId, b.id))
                      onStatus(t('Copia borrada'))
                    }}
                  >
                    {t('Borrar')}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {confirm && <p className="hint">{t('Tu partida actual se cambiará por esta copia. Antes, Okio guardará la actual como otra copia, por si quieres volver.')}</p>}
    </section>
  )
}

/** Mods de Eden del juego: activar y desactivar sin borrarlos. */
export function ModsSection({
  titleId,
  extras,
  setExtras,
  playing,
  onStatus
}: {
  titleId: string
  extras: GameExtras
  setExtras: (e: GameExtras) => void
  playing: boolean
  onStatus: (s: string) => void
}) {
  const [busy, setBusy] = useState(false)
  return (
    <section className="extras">
      <div className="files-head">
        <h2>Mods</h2>
        <button className="link" onClick={() => api.openGameFolder(titleId, 'mods')}>
          {t('Abrir carpeta de mods')}
        </button>
      </div>
      {extras.mods.length === 0 ? (
        <p className="muted small">
          {t('No hay mods. Para instalar uno, abre la carpeta de mods y copia dentro la carpeta del mod (la que contiene')} <code>exefs</code> {t('o')} <code>romfs</code>).
        </p>
      ) : (
        <>
          {playing && <p className="hint">{t('Cierra el juego para activar o desactivar mods: Eden los lee al abrirlo.')}</p>}
          <ul className="mod-list">
            {extras.mods.map((m) => (
              <li key={m.name}>
                <label className="setting toggle">
                  <div>
                    <div className="setting-name">{m.name}</div>
                    <div className="setting-sub">{m.parts.length ? m.parts.join(', ') : t('Sin carpetas conocidas')}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={m.enabled}
                    disabled={busy || playing}
                    onChange={async (e) => {
                      setBusy(true)
                      const res = await api.setModEnabled(titleId, m.name, e.target.checked)
                      setBusy(false)
                      setExtras(res.extras)
                      onStatus(res.ok ? `${m.name}: ${e.target.checked ? t('activado') : t('desactivado')}` : t('No se pudo cambiar: {0}', res.error))
                    }}
                  />
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

/** Capturas que hiciste en Eden con este juego. */
export function ShotsSection({ titleId, extras }: { titleId: string; extras: GameExtras }) {
  if (!extras.shots.length) return null
  return (
    <section className="extras">
      <div className="files-head">
        <h2>{t('Tus capturas')}</h2>
        <button className="link" onClick={() => api.openGameFolder(titleId, 'shots')}>
          {t('Abrir carpeta')}
        </button>
      </div>
      <Screenshots urls={extras.shots.map((s) => s.url)} />
    </section>
  )
}
