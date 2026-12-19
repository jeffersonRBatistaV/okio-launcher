import assert from 'node:assert/strict'
import { test } from 'node:test'
import { joyMask, watchScript, xinputMask } from '../src/main/pad-watch.ts'
import { assignButton, buttonOrder, defaultPadConfig, holdText, normalizePadConfig } from '../src/shared/pad-config.ts'

test('normalizePadConfig descarta lo que no vale', () => {
  const def = defaultPadConfig()
  assert.deepEqual(normalizePadConfig(undefined), def)
  assert.deepEqual(normalizePadConfig({ map: { accept: 1 }, stop: [8, 8], stopHoldMs: 7 }), def)
  assert.deepEqual(normalizePadConfig({ map: { ...def.map, accept: 1 } }).map, def.map, 'dos acciones en un botón')
  assert.deepEqual(normalizePadConfig({ stop: [0, 9] }).stop, [8, 9], 'A no vale para cerrar')
  const ok = { map: { ...def.map, accept: 1, back: 0 }, stop: [4, 5], stopHoldMs: 2000 }
  assert.deepEqual(normalizePadConfig(ok), ok)
})

test('assignButton intercambia con la acción que tuviera el botón', () => {
  const { map } = defaultPadConfig()
  const next = assignButton(map, 'accept', 1)
  assert.equal(next.accept, 1)
  assert.equal(next.back, 0)
  assert.equal(assignButton(map, 'random', 8).random, 8)
  assert.equal(assignButton(map, 'accept', 12), map, 'la cruceta no se asigna')
})

test('buttonOrder lee cada botón una sola vez', () => {
  const { map } = defaultPadConfig()
  assert.deepEqual(buttonOrder(map), Array.from({ length: 17 }, (_, i) => i))
  const order = buttonOrder(assignButton(assignButton(map, 'accept', 1), 'random', 9))
  assert.equal(order[0], 1)
  assert.equal(order[1], 0)
  assert.equal(order[10], 9)
  assert.equal(new Set(order).size, 17)
  assert.deepEqual(order.slice(12, 16), [12, 13, 14, 15])
})

test('máscaras y guion del lector del combo', () => {
  assert.equal(xinputMask([8, 9]), 0x30)
  assert.equal(xinputMask([6, 4]), 0x100)
  assert.equal(joyMask([8, 9]), 0x300)
  assert.match(watchScript([6, 9], 1500, 42), /Run\(16, \$true, \$false, 576, 1500, 42\)$/)
  assert.equal(holdText(1500), '1,5 s')
})
