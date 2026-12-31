import { locale, t } from '../../shared/i18n.ts'
import { useEffect, useState } from 'react'
import type { Game, PlayStats } from '../../shared/types.ts'
import { api, formatHours } from './util.ts'

export function hm(seconds: number): string {
  if (seconds < 60) return '0 min'
  const h = Math.floor(seconds / 3600)
  const m = Math.round((seconds % 3600) / 60)
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`
}

/** Tus partidas desde Okio: esta semana, rachas y lo más jugado del mes. */
export function StatsPanel({ games, version }: { games: Game[]; version: number }) {
  const [stats, setStats] = useState<PlayStats | null>(null)
  useEffect(() => {
    api.playStats().then(setStats)
  }, [version])
  if (!stats) return <div className="stats skeleton" style={{ height: 220 }} />
  if (!stats.sessions)
    return (
      <div className="stats">
        <p className="muted">
          {t('Aún no hay partidas apuntadas. Okio apunta cada partida que abres desde aquí (cuándo empieza y cuándo cierras el juego) y con eso hace estas estadísticas.')}
        </p>
      </div>
    )
  const max = Math.max(...stats.last7.map((d) => d.seconds), 1)
  const name = (id: string) => games.find((g) => g.titleId === id)?.name ?? id
  const monthName = new Date().toLocaleDateString(locale(), { month: 'long' })
  return (
    <div className="stats">
      <div className="stat-tiles">
        <div className="stat">
          <span>{t('Esta semana')}</span>
          <b>{hm(stats.weekSeconds)}</b>
        </div>
        <div className="stat">
          <span>{t('Racha')}</span>
          <b>
            {stats.streak} {stats.streak === 1 ? t('día') : t('días')}
          </b>
          <small>{t('Récord:')} {stats.longestStreak}</small>
        </div>
        <div className="stat">
          <span>{t('Partidas')}</span>
          <b>{stats.sessions}</b>
          <small>{formatHours(stats.totalSeconds)} {t('en total')}</small>
        </div>
        <div className="stat">
          <span>{t('Media por partida')}</span>
          <b>{hm(stats.averageSessionSeconds)}</b>
        </div>
      </div>

      <div className="stats-cols">
        <div>
          <h3>{t('Últimos 7 días')}</h3>
          <ol className="bars" aria-label={t('Tiempo jugado cada día de los últimos 7 días')}>
            {stats.last7.map((d) => {
              const label = new Date(d.day).toLocaleDateString(locale(), { weekday: 'short' })
              return (
                <li key={d.day} title={`${new Date(d.day).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })}: ${hm(d.seconds)}`}>
                  <span className="bar-value">{d.seconds >= 60 ? hm(d.seconds) : ''}</span>
                  <span className="bar" style={{ height: `${Math.max(2, (d.seconds / max) * 100)}%` }} />
                  <span className="bar-label">{label}</span>
                </li>
              )
            })}
          </ol>
        </div>
        <div>
          <h3>{t('Lo más jugado en')} {monthName}</h3>
          {stats.topThisMonth.length === 0 ? (
            <p className="muted small">{t('Este mes aún no has jugado.')}</p>
          ) : (
            <ol className="top-list">
              {stats.topThisMonth.map((t) => (
                <li key={t.titleId}>
                  <span>{name(t.titleId)}</span>
                  <b>{hm(t.seconds)}</b>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
      {stats.since && (
        <p className="muted small">
          {t('Desde el')} {new Date(stats.since).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' })}{t(', solo con los juegos abiertos desde Okio.')}
        </p>
      )}
    </div>
  )
}
