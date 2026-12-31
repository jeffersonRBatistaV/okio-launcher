import { locale, t } from '../../shared/i18n.ts'
import { useEffect, useRef, useState } from 'react'
import { GAME_STATUSES, NOTE_MAX, type GameStatus } from '../../shared/journal.ts'
import type { Game, GamePlayStats } from '../../shared/types.ts'
import { hm } from './Stats.tsx'
import { api, timeAgo } from './util.ts'

export function statusLabel(s: GameStatus): string {
  switch (s) {
    case 'backlog':
      return t('Pendiente')
    case 'playing':
      return t('Jugando')
    case 'finished':
      return t('Terminado')
    case 'completed':
      return t('Completado al 100 %')
    case 'dropped':
      return t('Abandonado')
  }
}

export const STATUS_ICON: Record<GameStatus, string> = {
  backlog: '◷',
  playing: '▶',
  finished: '✓',
  completed: '★',
  dropped: '✕'
}

/** Tu diario del juego: en qué punto vas y una nota para acordarte de por dónde ibas. */
export function JournalSection({ game, onStatus }: { game: Game; onStatus: (s: string) => void }) {
  const [draft, setDraft] = useState(game.note ?? '')
  /** La última nota que esta ficha conoce como guardada (para no pisar lo que se está escribiendo). */
  const known = useRef(game.note ?? '')
  const latest = useRef({ titleId: game.titleId, draft })
  latest.current = { titleId: game.titleId, draft }

  // Otro juego, o la nota cambió desde fuera sin cambios aquí: se coge la de la biblioteca.
  useEffect(() => {
    const note = game.note ?? ''
    setDraft((d) => (d.trim() === known.current ? note : d))
    known.current = note
  }, [game.note])
  useEffect(() => {
    setDraft(game.note ?? '')
    known.current = game.note ?? ''
  }, [game.titleId])

  const dirty = draft.trim() !== (game.note ?? '')
  const save = (titleId: string, text: string) => {
    known.current = text.trim()
    return api.setJournal(titleId, { note: text })
  }
  // Se guarda sola al dejar de escribir un momento, y al salir de la ficha si quedó algo.
  useEffect(() => {
    if (!dirty) return
    const id = setTimeout(() => void save(game.titleId, draft), 1200)
    return () => clearTimeout(id)
  }, [draft, dirty, game.titleId])
  useEffect(
    () => () => {
      const { titleId, draft } = latest.current
      if (draft.trim() !== known.current) void save(titleId, draft)
    },
    [game.titleId]
  )
  const saveNote = async () => {
    if (!dirty) return
    await save(game.titleId, draft)
    onStatus(draft.trim() ? t('Nota guardada') : t('Nota borrada'))
  }

  return (
    <section className="journal">
      <h2>{t('Tu diario')}</h2>
      <div className="journal-status" role="radiogroup" aria-label={t('Estado del juego')}>
        {GAME_STATUSES.map((s) => {
          const on = game.status === s
          return (
            <button
              key={s}
              role="radio"
              aria-checked={on}
              className={`chip status-${s} ${on ? 'active' : ''}`}
              title={on ? t('Pulsa otra vez para quitar el estado') : undefined}
              onClick={async () => {
                await api.setJournal(game.titleId, { status: on ? null : s })
                onStatus(on ? t('Estado quitado') : t('{0}: {1}', game.name, statusLabel(s)))
              }}
            >
              <span aria-hidden>{STATUS_ICON[s]}</span> {statusLabel(s)}
            </button>
          )
        })}
      </div>
      <textarea
        className="journal-note"
        rows={3}
        maxLength={NOTE_MAX}
        placeholder={t('Apunta por dónde vas, códigos, lo que te falta…')}
        aria-label={t('Nota sobre el juego')}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void saveNote()}
      />
      {dirty && (
        <div className="journal-actions">
          <button className="ghost" onClick={saveNote}>
            {t('Guardar nota')}
          </button>
          <button className="link" onClick={() => setDraft(game.note ?? '')}>
            {t('Descartar')}
          </button>
        </div>
      )}
    </section>
  )
}

/** Partidas de este juego abiertas desde Okio. */
export function PlayHistory({ titleId, version }: { titleId: string; version: number }) {
  const [st, setSt] = useState<GamePlayStats | null>(null)
  useEffect(() => {
    let live = true
    api.gamePlayStats(titleId).then((s) => live && setSt(s))
    return () => {
      live = false
    }
  }, [titleId, version])
  if (!st || !st.sessions) return null
  const max = Math.max(...st.recent.map((r) => r.seconds), 1)
  const date = (ms: number) => new Date(ms).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' })
  return (
    <section className="stats play-history">
      <h3>{t('Tus partidas')}</h3>
      <div className="stat-tiles">
        <div className="stat">
          <span>{t('Partidas')}</span>
          <b>{st.sessions}</b>
          <small>{t('en {0} días distintos', st.days)}</small>
        </div>
        <div className="stat">
          <span>{t('Tiempo total')}</span>
          <b>{hm(st.totalSeconds)}</b>
        </div>
        <div className="stat">
          <span>{t('Media por partida')}</span>
          <b>{hm(st.averageSeconds)}</b>
        </div>
        <div className="stat">
          <span>{t('La más larga')}</span>
          <b>{hm(st.longestSeconds)}</b>
        </div>
      </div>
      <ol className="session-list" aria-label={t('Últimas partidas')}>
        {st.recent.map((r) => (
          <li key={r.start} title={new Date(r.start).toLocaleString(locale())}>
            <span className="session-when">{timeAgo(r.start) || date(r.start)}</span>
            <span className="session-bar" style={{ width: `${Math.max(3, (r.seconds / max) * 100)}%` }} />
            <b>{hm(r.seconds)}</b>
          </li>
        ))}
      </ol>
      {st.firstPlayed && <p className="muted small">{t('Primera partida desde Okio: {0}', date(st.firstPlayed))}</p>}
    </section>
  )
}
