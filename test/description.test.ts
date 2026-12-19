import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseDescription, withoutIntro } from '../src/renderer/src/description.ts'

test('parseDescription separa párrafos y listas', () => {
  const text = 'Un juego.\nSegunda línea.\n\nIncluye:\n* Motor nuevo\n* Menos memoria\n- Mando\n\nY más.'
  assert.deepEqual(parseDescription(text), [
    { type: 'p', text: 'Un juego.\nSegunda línea.' },
    { type: 'p', text: 'Incluye:' },
    { type: 'ul', items: ['Motor nuevo', 'Menos memoria', 'Mando'] },
    { type: 'p', text: 'Y más.' }
  ])
})

test('parseDescription no confunde un guion dentro del texto con una lista', () => {
  assert.deepEqual(parseDescription('Acción - aventura\n-sin espacio'), [{ type: 'p', text: 'Acción - aventura\n-sin espacio' }])
  assert.deepEqual(parseDescription('\r\n\r\n'), [])
})

test('parseDescription convierte las líneas entre corchetes en subtítulos', () => {
  assert.deepEqual(parseDescription('Intro.\n[Sobre el juego]\nTexto.\n【Características】\n* Una'), [
    { type: 'p', text: 'Intro.' },
    { type: 'h', text: 'Sobre el juego' },
    { type: 'p', text: 'Texto.' },
    { type: 'h', text: 'Características' },
    { type: 'ul', items: ['Una'] }
  ])
  // Corchetes en medio de una frase no son un subtítulo.
  assert.deepEqual(parseDescription('Pulsa [A] para saltar'), [{ type: 'p', text: 'Pulsa [A] para saltar' }])
})

test('withoutIntro: quita la entradilla repetida al principio y deja el resto', () => {
  assert.equal(withoutIntro('Vive el Oeste\n\nCuando agentes…', 'Vive el Oeste'), 'Cuando agentes…')
  assert.equal(withoutIntro('Otra cosa\nVive el Oeste', 'Vive el Oeste'), 'Otra cosa\nVive el Oeste')
  assert.equal(withoutIntro('Texto', undefined), 'Texto')
})
