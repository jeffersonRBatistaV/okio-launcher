import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fpsOf, parseSample, readyScript, stepReady, type ReadyState } from '../src/main/emu-ready.ts'

test('fpsOf lee los formatos habituales de la barra de estado', () => {
  assert.equal(fpsOf('Game: 30 FPS'), 30)
  assert.equal(fpsOf('Game: 0 FPS'), 0)
  assert.equal(fpsOf('FPS: 59.9'), 59.9)
  assert.equal(fpsOf('60 fps'), 60)
  assert.equal(fpsOf('Juego: 28,5 FPS'), 28.5)
  assert.equal(fpsOf('Frame: 17.85 ms'), null)
  assert.equal(fpsOf('FPS'), null)
})

test('stepReady: la pantalla de carga aparece y se va', () => {
  const s: ReadyState = { seenBar: false }
  assert.equal(stepReady(s, { bar: false, fps: [], windows: 1 }), false)
  assert.equal(stepReady(s, { bar: true, fps: ['Game: 0 FPS'], windows: 1 }), false)
  assert.equal(stepReady(s, { bar: true, fps: ['Game: 30 FPS'], windows: 1 }), false)
  assert.equal(stepReady(s, { bar: false, fps: ['Game: 0 FPS'], windows: 1 }), true)
})

test('stepReady: sin barra, basta con FPS por encima de 0', () => {
  const s: ReadyState = { seenBar: false }
  assert.equal(stepReady(s, { bar: false, fps: ['Game: 0 FPS'], windows: 1 }), false)
  assert.equal(stepReady(s, { bar: false, fps: ['FPS: 60'], windows: 1 }), true)
})

test('stepReady: una segunda ventana (un error del emulador) suelta en seguida', () => {
  const s: ReadyState = { seenBar: false }
  assert.equal(stepReady(s, { bar: true, fps: [], windows: 2 }), true)
})

test('parseSample acepta la salida de ConvertTo-Json y rechaza basura', () => {
  assert.deepEqual(parseSample('{"bar":true,"fps":["Game: 0 FPS"],"windows":1}'), { bar: true, fps: ['Game: 0 FPS'], windows: 1 })
  // ConvertTo-Json deja un solo elemento sin array.
  assert.deepEqual(parseSample('{"fps":"Game: 3 FPS","bar":false,"windows":1}'), { bar: false, fps: ['Game: 3 FPS'], windows: 1 })
  assert.deepEqual(parseSample('{"fps":[],"bar":false}'), { bar: false, fps: [], windows: 0 })
  assert.equal(parseSample('nada'), null)
  assert.equal(parseSample('3'), null)
})

test('readyScript solo lleva números enteros', () => {
  const s = readyScript(1234.7, 99)
  assert.match(s, /\$target = 1234; \$parent = 99/)
})
