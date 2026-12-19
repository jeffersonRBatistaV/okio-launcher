import assert from 'node:assert/strict'
import { test } from 'node:test'
import { remainingText } from '../src/renderer/src/eta.ts'

const MB = 1024 * 1024

test('remainingText: tiempos normales', () => {
  assert.equal(remainingText({ received: 0, total: 30 * MB, speed: MB }), 'Quedan 30 s')
  assert.equal(remainingText({ received: 0, total: 600 * MB, speed: MB }), 'Quedan 10 min')
  assert.equal(remainingText({ received: 0, total: 5400 * MB, speed: MB }), 'Quedan 1 h 30 min')
  assert.equal(remainingText({ received: 0, total: 7199 * MB, speed: MB }), 'Quedan 2 h 0 min')
})

test('remainingText: una descarga parada no da un tiempo absurdo', () => {
  assert.equal(remainingText({ received: 99, total: 100, speed: 1e-20 }), 'Esperando datos')
  assert.equal(remainingText({ received: 0, total: 100 * MB, speed: 0 }), 'Esperando datos')
  assert.equal(remainingText({ received: 0, total: 6000 * MB, speed: 2048 }), 'Quedan más de 2 días')
  assert.equal(remainingText({ received: 5, total: 5, speed: MB }), null)
})
