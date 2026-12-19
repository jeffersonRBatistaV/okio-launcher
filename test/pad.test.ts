import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pickNext } from '../src/renderer/src/pad.ts'

const rect = (x: number, y: number, w = 100, h = 100) =>
  ({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h, x, y }) as DOMRect
const el = (name: string) => ({ name }) as unknown as HTMLElement

test('pickNext: en una fila, el vecino de al lado', () => {
  const a = el('a'), b = el('b'), c = el('c')
  const cands = [
    { el: a, rect: rect(0, 0) },
    { el: b, rect: rect(120, 0) },
    { el: c, rect: rect(240, 0) }
  ]
  assert.equal(pickNext(rect(0, 0), cands.slice(1), 'right'), b)
  assert.equal(pickNext(rect(240, 0), cands.slice(0, 2), 'left'), b)
  assert.equal(pickNext(rect(0, 0), cands.slice(1), 'left'), null)
})

test('pickNext: abajo prefiere lo alineado aunque haya algo más cerca en diagonal', () => {
  const below = el('below'), diag = el('diag')
  const got = pickNext(rect(0, 0), [{ el: diag, rect: rect(300, 110) }, { el: below, rect: rect(0, 180) }], 'down')
  assert.equal(got, below)
})

test('pickNext: un botón ancho debajo de una ficha cuenta como alineado', () => {
  const button = el('jugar')
  assert.equal(pickNext(rect(400, 0, 280, 280), [{ el: button, rect: rect(0, 320, 140, 56) }], 'down'), button)
})

test('pickNext: a la derecha de una tarjeta va la siguiente, no el chip de encima que asoma', () => {
  // Bandeja de Inicio: chips arriba, tarjetas debajo; el chip empieza 17 px antes del borde de la tarjeta.
  const chip = el('chip'), next = el('siguiente')
  const from = rect(48, 722, 216, 60)
  const got = pickNext(from, [{ el: chip, rect: rect(247, 670, 121, 36) }, { el: next, rect: rect(286, 722, 216, 60) }], 'right')
  assert.equal(got, next)
})

test('pickNext: abajo no va a un vecino de la misma fila aunque esté unos píxeles más bajo', () => {
  const side = el('lado'), below = el('debajo')
  const from = rect(0, 0, 120, 36)
  const got = pickNext(from, [{ el: side, rect: rect(130, 4, 120, 40) }, { el: below, rect: rect(0, 80, 200, 200) }], 'down')
  assert.equal(got, below)
})

test('pickNext: al final de una fila de chips, derecha no baja en diagonal a una tarjeta', () => {
  const card = el('tarjeta')
  assert.equal(pickNext(rect(226, 314, 196, 42), [{ el: card, rect: rect(440, 377, 174, 291) }], 'right'), null)
})

test('pickNext: arriba gana lo cercano aunque esté a un lado, no lo alineado del otro extremo', () => {
  const jugar = el('jugar'), barra = el('barra')
  // «Eliminar juego» a la derecha y abajo; «Jugar» más arriba a la izquierda; un botón de la barra superior alineado.
  const from = rect(925, 772, 140, 44)
  const got = pickNext(from, [{ el: jugar, rect: rect(48, 456, 126, 48) }, { el: barra, rect: rect(926, 14, 44, 44) }], 'up')
  assert.equal(got, jugar)
})
