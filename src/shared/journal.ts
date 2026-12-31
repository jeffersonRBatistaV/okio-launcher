/*
 * Diario de juegos: en qué punto vas con cada juego (backlog) y una nota propia.
 * Sin Electron, para poder probarlo y usarlo en la ventana y en el proceso principal.
 */

export const GAME_STATUSES = ['backlog', 'playing', 'finished', 'completed', 'dropped'] as const
export type GameStatus = (typeof GAME_STATUSES)[number]

export interface JournalEntry {
  status?: GameStatus
  note?: string
  /** Cuándo cambió el estado por última vez (ms). */
  statusAt?: number
}

export type Journal = Record<string, JournalEntry>

export const NOTE_MAX = 2000

export function isGameStatus(v: unknown): v is GameStatus {
  return typeof v === 'string' && (GAME_STATUSES as readonly string[]).includes(v)
}

function cleanNote(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  const s = v.replace(/\r\n?/g, '\n').trim().slice(0, NOTE_MAX)
  return s || undefined
}

/** Limpia lo leído de settings.json: quita estados desconocidos, notas vacías y entradas sin nada. */
export function normalizeJournal(raw: unknown): Journal {
  const out: Journal = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== 'object' || id.length > 64) continue
    const e = v as Record<string, unknown>
    const entry: JournalEntry = {}
    if (isGameStatus(e.status)) {
      entry.status = e.status
      if (typeof e.statusAt === 'number' && Number.isFinite(e.statusAt)) entry.statusAt = e.statusAt
    }
    const note = cleanNote(e.note)
    if (note) entry.note = note
    if (entry.status || entry.note) out[id] = entry
  }
  return out
}

/**
 * Cambia el estado (null lo quita) o la nota ('' la borra) de un juego.
 * Devuelve un diario nuevo; el de entrada no se toca.
 */
export function updateJournal(
  journal: Journal,
  titleId: string,
  patch: { status?: GameStatus | null; note?: string | null },
  now = Date.now()
): Journal {
  const prev = journal[titleId] ?? {}
  const next: JournalEntry = { ...prev }
  if (patch.status !== undefined) {
    if (patch.status === null) {
      delete next.status
      delete next.statusAt
    } else if (isGameStatus(patch.status) && patch.status !== prev.status) {
      next.status = patch.status
      next.statusAt = now
    }
  }
  if (patch.note !== undefined) {
    const note = cleanNote(patch.note)
    if (note) next.note = note
    else delete next.note
  }
  const out = { ...journal }
  if (next.status || next.note) out[titleId] = next
  else delete out[titleId]
  return out
}

/** Al abrir un juego sin estado, o que estaba pendiente, pasa a "Jugando". */
export function markPlaying(journal: Journal, titleId: string, now = Date.now()): Journal {
  const s = journal[titleId]?.status
  if (s && s !== 'backlog') return journal
  return updateJournal(journal, titleId, { status: 'playing' }, now)
}
