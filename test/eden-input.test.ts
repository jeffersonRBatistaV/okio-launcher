import { test } from 'node:test'
import assert from 'node:assert/strict'
import { relaxSdlGuids } from '../src/main/eden-input.ts'

const CONFIG = [
  '[Controls]',
  'player_0_connected=true',
  'player_0_button_a="engine:sdl,port:0,guid:030000005e040000e002000000007801,button:1"',
  'player_0_button_b="engine:sdl,port:0,guid:030000005e040000e002000000007801,button:0"',
  'player_0_lstick="engine:sdl,port:0,guid:030000005e040000e002000000007801,axis_x:0,axis_y:1"',
  'player_1_connected=false',
  'player_1_button_a="engine:sdl,guid:030000007e0500000920000000006803,port:0,pad:0,button:0"',
  'player_1_button_a_dup="engine:sdl,port:0,guid:030000005e040000e002000000007801,button:2"'
].join('\n')

test('relaxSdlGuids: quita el guid del jugador conectado y respeta a los demás', () => {
  const { text, changed } = relaxSdlGuids(CONFIG)
  assert.equal(changed, true)
  const lines = text.split('\n')
  assert.equal(lines[2], 'player_0_button_a="engine:sdl,port:0,button:1"')
  assert.equal(lines[3], 'player_0_button_b="engine:sdl,port:0,button:0"')
  assert.equal(lines[4], 'player_0_lstick="engine:sdl,port:0,axis_x:0,axis_y:1"')
  assert.equal(lines[6], 'player_1_button_a="engine:sdl,guid:030000007e0500000920000000006803,port:0,pad:0,button:0"')
  assert.equal(lines[7], 'player_1_button_a_dup="engine:sdl,port:0,guid:030000005e040000e002000000007801,button:2"')
})

test('relaxSdlGuids: quita guid al inicio del valor y conserva CRLF', () => {
  const ini = [
    '[Controls]',
    'player_2_connected=true',
    'player_2_button_a="engine:sdl,guid:030000005e040000e002000000007801,port:0,button:1"'
  ].join('\r\n')
  const { text, changed } = relaxSdlGuids(ini)
  assert.equal(changed, true)
  assert.ok(text.includes('player_2_button_a="engine:sdl,port:0,button:1"'))
  assert.ok(text.includes('\r\n'))
})

test('relaxSdlGuids: sin guids no cambia nada (idempotente)', () => {
  const ini = CONFIG.replace(/guid:[0-9a-f]+,/g, '')
  const first = relaxSdlGuids(ini)
  assert.equal(first.changed, false)
  assert.equal(first.text, ini)
  const second = relaxSdlGuids(relaxSdlGuids(CONFIG).text)
  assert.equal(second.changed, false)
})

test('relaxSdlGuids: sin líneas connected relaja el jugador 0 por defecto', () => {
  const ini = 'player_0_button_a="engine:sdl,port:0,guid:030000005e040000e002000000007801,button:1"'
  const { text, changed } = relaxSdlGuids(ini)
  assert.equal(changed, true)
  assert.equal(text, 'player_0_button_a="engine:sdl,port:0,button:1"')
})
