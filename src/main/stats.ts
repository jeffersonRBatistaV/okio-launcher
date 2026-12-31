import type { GamePlayStats, PlaySession, PlayStats } from '../shared/types.ts'

/*
 * Estadísticas a partir de las sesiones que Okio apunta al cerrar Eden
 * (inicio y fin de cada partida lanzada desde Okio).
 */

const DAY = 86_400_000

/** Medianoche local del día de una fecha. */
export function dayStart(ms: number): number {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** Segundos de cada sesión repartidos por día local (una partida de 23:00 a 01:00 cuenta en los dos). */
export function secondsByDay(sessions: PlaySession[]): Map<number, number> {
  const out = new Map<number, number>()
  for (const s of sessions) {
    let from = s.start
    while (from < s.end) {
      const day = dayStart(from)
      const next = new Date(day)
      next.setDate(next.getDate() + 1)
      const to = Math.min(s.end, next.getTime())
      out.set(day, (out.get(day) ?? 0) + (to - from) / 1000)
      from = to
    }
  }
  return out
}

/** Días seguidos con alguna partida, contando hasta hoy (o hasta ayer si hoy aún no has jugado). */
export function currentStreak(days: Set<number>, now: number): number {
  let day = dayStart(now)
  if (!days.has(day)) day = dayStart(day - DAY / 2)
  let n = 0
  while (days.has(day)) {
    n++
    day = dayStart(day - DAY / 2)
  }
  return n
}

export function longestStreak(days: Set<number>): number {
  const sorted = [...days].sort((a, b) => a - b)
  let best = 0
  let run = 0
  let prev = 0
  for (const d of sorted) {
    run = prev && dayStart(prev + DAY * 1.5) === d ? run + 1 : 1
    best = Math.max(best, run)
    prev = d
  }
  return best
}

/** Historial de un juego: sus partidas desde Okio, la más larga y las últimas. */
export function gameStats(sessions: PlaySession[], titleId: string, recent = 8): GamePlayStats {
  const mine = sessions.filter((s) => s.titleId === titleId && s.end - s.start >= 60_000).sort((a, b) => a.start - b.start)
  const secs = (s: PlaySession) => Math.round((s.end - s.start) / 1000)
  const total = mine.reduce((n, s) => n + secs(s), 0)
  return {
    sessions: mine.length,
    totalSeconds: total,
    averageSeconds: mine.length ? Math.round(total / mine.length) : 0,
    longestSeconds: mine.reduce((n, s) => Math.max(n, secs(s)), 0),
    firstPlayed: mine[0]?.start ?? null,
    days: new Set(mine.map((s) => dayStart(s.start))).size,
    recent: mine
      .slice(-recent)
      .reverse()
      .map((s) => ({ start: s.start, seconds: secs(s) }))
  }
}

export function computeStats(sessions: PlaySession[], now = Date.now()): PlayStats {
  // Sesiones de menos de un minuto (el juego no llegó a arrancar) no cuentan.
  const valid = sessions.filter((s) => s.end - s.start >= 60_000)
  const byDay = secondsByDay(valid)
  const played = new Set([...byDay.entries()].filter(([, s]) => s >= 60).map(([d]) => d))

  const today = dayStart(now)
  const last7: { day: number; seconds: number }[] = []
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today)
    d.setDate(d.getDate() - i)
    const day = d.getTime()
    last7.push({ day, seconds: Math.round(byDay.get(day) ?? 0) })
  }

  const month = new Date(now)
  month.setDate(1)
  month.setHours(0, 0, 0, 0)
  const perGame = new Map<string, number>()
  for (const s of valid) {
    const from = Math.max(s.start, month.getTime())
    if (s.end > from) perGame.set(s.titleId, (perGame.get(s.titleId) ?? 0) + (s.end - from) / 1000)
  }
  const top = [...perGame.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)

  const total = valid.reduce((n, s) => n + (s.end - s.start) / 1000, 0)
  const weekSeconds = last7.reduce((n, d) => n + d.seconds, 0)
  return {
    sessions: valid.length,
    totalSeconds: Math.round(total),
    weekSeconds,
    averageSessionSeconds: valid.length ? Math.round(total / valid.length) : 0,
    last7,
    streak: currentStreak(played, now),
    longestStreak: longestStreak(played),
    topThisMonth: top.map(([titleId, seconds]) => ({ titleId, seconds: Math.round(seconds) })),
    since: valid.length ? Math.min(...valid.map((s) => s.start)) : null
  }
}
