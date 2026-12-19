import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chordHold, newChordState } from '../src/renderer/src/chord.ts'

test('chordHold: dispara al mantener Back + Start 1,5 s y una sola vez por pulsación', () => {
  let s = newChordState()
  let r = chordHold(s, false, false, 0)
  assert.equal(r.fire, false)
  r = chordHold(r.state, true, true, 1000)
  assert.equal(r.fire, false)
  r = chordHold(r.state, true, true, 2499)
  assert.equal(r.fire, false)
  r = chordHold(r.state, true, true, 2500)
  assert.equal(r.fire, true)
  s = r.state
  r = chordHold(s, true, true, 3000)
  assert.equal(r.fire, false)
  r = chordHold(r.state, true, true, 9000)
  assert.equal(r.fire, false)
})

test('chordHold: soltar antes de tiempo no dispara y reinicia la espera', () => {
  let r = chordHold(newChordState(), true, true, 0)
  r = chordHold(r.state, true, true, 1000)
  r = chordHold(r.state, true, false, 1100)
  assert.equal(r.fire, false)
  // Vuelve a pulsar ambos: cuenta desde cero.
  r = chordHold(r.state, true, true, 1500)
  r = chordHold(r.state, true, true, 2999)
  assert.equal(r.fire, false)
  r = chordHold(r.state, true, true, 3000)
  assert.equal(r.fire, true)
})

test('chordHold: solo un botón o ninguno no hace nada', () => {
  let r = chordHold(newChordState(), true, false, 0)
  r = chordHold(r.state, true, false, 5000)
  assert.equal(r.fire, false)
  r = chordHold(r.state, false, true, 5100)
  r = chordHold(r.state, false, true, 9000)
  assert.equal(r.fire, false)
  r = chordHold(r.state, true, true, 10000)
  r = chordHold(r.state, true, true, 11500)
  assert.equal(r.fire, true)
})

test('chordHold: respeta holdMs personalizado', () => {
  let r = chordHold(newChordState(), true, true, 0, 500)
  assert.equal(r.fire, false)
  r = chordHold(r.state, true, true, 500, 500)
  assert.equal(r.fire, true)
})
