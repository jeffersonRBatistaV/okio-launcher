import { test } from 'node:test'
import assert from 'node:assert/strict'
import { restoreBounds } from '../src/main/windowstate.ts'

const screen = [{ x: 0, y: 0, width: 1920, height: 1040 }]

test('restoreBounds: devuelve la posición guardada si está en pantalla', () => {
  assert.deepEqual(restoreBounds({ x: 100, y: 50, width: 1200, height: 800, maximized: true }, screen), {
    x: 100, y: 50, width: 1200, height: 800, maximized: true
  })
})

test('restoreBounds: descarta una posición en un monitor que ya no está', () => {
  assert.equal(restoreBounds({ x: 2500, y: 100, width: 1200, height: 800 }, screen), null)
  assert.equal(restoreBounds({ x: 100, y: -900, width: 1200, height: 800 }, screen), null)
})

test('restoreBounds: datos rotos o tamaños menores que el mínimo', () => {
  assert.equal(restoreBounds(null, screen), null)
  assert.equal(restoreBounds({ x: 'a', y: 0, width: 10, height: 10 }, screen), null)
  assert.deepEqual(restoreBounds({ x: 0, y: 0, width: 300, height: 200 }, screen), { x: 0, y: 0, width: 900, height: 600, maximized: false })
})
