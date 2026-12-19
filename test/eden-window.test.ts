import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  escapeQt,
  parseGeometry,
  readIniBytes,
  retarget,
  serializeGeometry,
  unescapeQt,
  writeIniBytes,
  type Rect
} from '../src/main/eden-window.ts'

// window_state.ini real de Eden: ventana maximizada en la pantalla principal (1920×1080).
const INI = String.raw`[General]
geometry=@ByteArray(\x1\xd9\xd0\xcb\0\x3\0\0\0\0\0\0\xff\xff\xff\xf7\0\0\a\x7f\0\0\x3\xfb\0\0\0\x1\0\0\0 \0\0\al\0\0\x3\xea\0\0\0\0\x2\0\0\0\a\x80\0\0\0\0\0\0\0\x1d\0\0\a\x7f\0\0\x3\xfb)
geometryRenderWindow=@ByteArray(\x1\xd9\xd0\xcb\0\x3\0\0\0\0\0\x1\0\0\0\xdc\0\0\x5\0\0\0\x3\xab\0\0\0\0\0\0\0\0\xff\xff\xff\xff\xff\xff\xff\xff\0\0\0\0\0\0\0\0\a\x80\0\0\0\x1\0\0\0\xdc\0\0\x5\0\0\0\x3\xab)
`

// Pantalla principal y otra a la izquierda, más arriba (como en un portátil con monitor).
const PRIMARY: Rect = { x: 0, y: 0, width: 1920, height: 1080 }
const PRIMARY_WORK: Rect = { x: 0, y: 0, width: 1920, height: 1020 }
const LEFT: Rect = { x: -1920, y: -86, width: 1920, height: 1080 }
const LEFT_WORK: Rect = { x: -1920, y: -86, width: 1920, height: 1032 }

test('eden-window: lee la geometría guardada por Eden', () => {
  const g = parseGeometry(readIniBytes(INI, 'geometry')!)!
  assert.equal(g.major, 3)
  assert.deepEqual(g.frame, [0, -9, 1919, 1019])
  assert.deepEqual(g.normal, [1, 32, 1900, 1002])
  assert.equal(g.screen, 0)
  assert.equal(g.maximized, 2)
  assert.equal(g.screenWidth, 1920)
  assert.deepEqual(g.geometry, [0, 29, 1919, 1019])
})

test('eden-window: leer y volver a escribir deja el fichero igual', () => {
  for (const key of ['geometry', 'geometryRenderWindow']) {
    const bytes = readIniBytes(INI, key)!
    assert.deepEqual(serializeGeometry(parseGeometry(bytes)!), bytes)
    assert.equal(writeIniBytes(INI, key, bytes), INI)
  }
})

test('eden-window: el escapado no confunde un dígito tras \\x o \\0', () => {
  const b = Buffer.from([0x03, 0x31, 0x00, 0x37, 0x41, 0x2c, 0x5c, 0x22, 0xff])
  assert.deepEqual(unescapeQt(escapeQt(b)), b)
})

test('eden-window: lleva la ventana maximizada a la pantalla de Okio', () => {
  const g = parseGeometry(readIniBytes(INI, 'geometry')!)!
  const next = retarget(g, { index: 1, bounds: LEFT, work: LEFT_WORK }, [PRIMARY_WORK, LEFT_WORK])!
  assert.equal(next.screen, 1)
  assert.equal(next.screenWidth, 1920)
  assert.equal(next.maximized, 2)
  // Todo dentro del área útil de la pantalla izquierda.
  for (const r of [next.normal, next.geometry!]) {
    assert.ok(r[0] >= LEFT_WORK.x && r[2] < LEFT_WORK.x + LEFT_WORK.width, `x ${r}`)
    assert.ok(r[1] >= LEFT_WORK.y && r[3] < LEFT_WORK.y + LEFT_WORK.height, `y ${r}`)
  }
  // El marco se desplaza igual que el área cliente.
  assert.equal(next.frame[0] - g.frame[0], next.geometry![0] - g.geometry![0])
})

test('eden-window: si ya está en la pantalla de Okio no se toca', () => {
  const g = parseGeometry(readIniBytes(INI, 'geometry')!)!
  assert.equal(retarget(g, { index: 0, bounds: PRIMARY, work: PRIMARY_WORK }, [PRIMARY_WORK, LEFT_WORK]), null)
})

test('eden-window: una ventana más grande que la pantalla de destino se encoge', () => {
  const g = parseGeometry(readIniBytes(INI, 'geometry')!)!
  const small: Rect = { x: 1920, y: 0, width: 1280, height: 680 }
  const next = retarget(g, { index: 1, bounds: { x: 1920, y: 0, width: 1280, height: 720 }, work: small }, [PRIMARY_WORK, small])!
  assert.ok(next.normal[2] - next.normal[0] + 1 <= 1280)
  assert.ok(next.normal[3] - next.normal[1] + 1 <= 680)
})
