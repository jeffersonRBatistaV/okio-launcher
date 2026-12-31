import { test } from 'node:test'
import assert from 'node:assert/strict'
import { markPlaying, normalizeJournal, NOTE_MAX, updateJournal } from '../src/shared/journal.ts'
import { gameBytes, staleUpdates, storageSummary } from '../src/shared/storage.ts'
import { gameStats } from '../src/main/stats.ts'
import type { Game, GameFile } from '../src/shared/types.ts'

test('normalizeJournal descarta lo que no vale', () => {
  const j = normalizeJournal({
    A: { status: 'playing', statusAt: 5, note: '  hola  ' },
    B: { status: 'raro', note: '' },
    C: { note: 'x'.repeat(NOTE_MAX + 50) },
    D: 'nope',
    E: { status: 'finished', statusAt: 'ayer' }
  })
  assert.deepEqual(j.A, { status: 'playing', statusAt: 5, note: 'hola' })
  assert.equal(j.B, undefined)
  assert.equal(j.C.note!.length, NOTE_MAX)
  assert.equal(j.D, undefined)
  assert.deepEqual(j.E, { status: 'finished' })
  assert.deepEqual(normalizeJournal(null), {})
  assert.deepEqual(normalizeJournal([1, 2]), {})
})

test('updateJournal cambia estado y nota sin tocar el original', () => {
  const start = { A: { status: 'backlog' as const, statusAt: 1 } }
  const a = updateJournal(start, 'A', { status: 'finished' }, 100)
  assert.deepEqual(a.A, { status: 'finished', statusAt: 100 })
  assert.deepEqual(start.A, { status: 'backlog', statusAt: 1 })
  // El mismo estado no cambia la fecha.
  assert.equal(updateJournal(a, 'A', { status: 'finished' }, 200).A.statusAt, 100)
  const b = updateJournal(a, 'A', { note: 'jefe final\r\nen el castillo' })
  assert.equal(b.A.note, 'jefe final\nen el castillo')
  // Quitar estado y nota borra la entrada.
  const c = updateJournal(updateJournal(b, 'A', { status: null }), 'A', { note: '  ' })
  assert.equal(c.A, undefined)
})

test('markPlaying solo pisa "sin estado" o "pendiente"', () => {
  assert.equal(markPlaying({}, 'A', 7).A.status, 'playing')
  assert.equal(markPlaying({ A: { status: 'backlog' } }, 'A').A.status, 'playing')
  const done = { A: { status: 'completed' as const } }
  assert.equal(markPlaying(done, 'A'), done)
})

const file = (version: number | null, size: number, kind: GameFile['kind'] = 'update'): GameFile => ({
  path: `C:/g/${kind}-${version}-${size}.nsp`, fileName: `x.nsp`, titleId: '0100000000010800', kind, version, size
})
const game = (titleId: string, base: number, updates: GameFile[], dlc: GameFile[] = []): Game => ({
  titleId, name: titleId, baseFile: file(null, base, 'base'), updates, dlc, meta: null, playSeconds: 0, lastPlayed: null, addedAt: null
})

test('staleUpdates deja la más nueva y las de versión desconocida', () => {
  const g = game('A', 10, [file(131072, 3), file(65536, 2), file(null, 9), file(0, 1)])
  assert.deepEqual(staleUpdates(g).map((f) => f.version), [65536, 0])
  assert.deepEqual(staleUpdates(game('B', 1, [file(65536, 1)])), [])
  // Duplicado de la versión más nueva: sobra uno.
  assert.equal(staleUpdates(game('C', 1, [file(65536, 1), file(65536, 2)])).length, 1)
})

test('storageSummary suma, ordena y junta lo que sobra', () => {
  const a = game('A', 100, [file(131072, 5), file(65536, 4)])
  const b = game('B', 300, [], [file(null, 50, 'dlc')])
  const s = storageSummary([a, b])
  assert.equal(gameBytes(b), 350)
  assert.equal(s.totalBytes, 459)
  assert.deepEqual(s.largest.map((g) => g.titleId), ['B', 'A'])
  assert.equal(s.stale.length, 1)
  assert.equal(s.staleBytes, 4)
})

test('gameStats: solo ese juego y partidas de al menos un minuto', () => {
  const min = 60_000
  const day = 86_400_000
  const t0 = new Date(2026, 0, 10, 12).getTime()
  const st = gameStats(
    [
      { titleId: 'A', start: t0, end: t0 + 30 * min },
      { titleId: 'A', start: t0 + 2 * day, end: t0 + 2 * day + 90 * min },
      { titleId: 'A', start: t0 + 3 * day, end: t0 + 3 * day + 10_000 },
      { titleId: 'B', start: t0, end: t0 + 60 * min }
    ],
    'A'
  )
  assert.equal(st.sessions, 2)
  assert.equal(st.totalSeconds, 120 * 60)
  assert.equal(st.averageSeconds, 60 * 60)
  assert.equal(st.longestSeconds, 90 * 60)
  assert.equal(st.firstPlayed, t0)
  assert.equal(st.days, 2)
  assert.deepEqual(st.recent.map((r) => r.seconds), [90 * 60, 30 * 60])
  assert.equal(gameStats([], 'A').firstPlayed, null)
})
