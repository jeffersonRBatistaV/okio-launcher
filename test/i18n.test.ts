import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { EN } from '../src/shared/en.ts'
import { locale, setLang, t } from '../src/shared/i18n.ts'

after(() => setLang('es'))

const files = (readdirSync('src', { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => join('src', f))

test('todos los textos del código están en inglés', () => {
  const missing: string[] = []
  for (const f of files) {
    const src = readFileSync(f, 'utf8')
    for (const m of src.matchAll(/(?<![\w.])t\(\s*'((?:[^'\\]|\\.)*)'/g)) {
      const key = m[1].replace(/\\(.)/g, '$1')
      if (!Object.hasOwn(EN, key)) missing.push(`${f}: ${key}`)
    }
  }
  assert.deepEqual(missing, [])
})

test('las traducciones usan los mismos huecos que el original', () => {
  const holes = (s: string) => [...s.matchAll(/\{\d+\}/g)].map((m) => m[0]).sort().join()
  for (const [es, en] of Object.entries(EN)) assert.equal(holes(en), holes(es), es)
})

test('t cambia de idioma y rellena los valores', () => {
  setLang('es')
  assert.equal(t('Quedan {0} h {1} min', 1, 30), 'Quedan 1 h 30 min')
  assert.equal(locale(), 'es')
  setLang('en')
  assert.equal(t('Quedan {0} h {1} min', 1, 30), '1 h 30 min left')
  assert.equal(t('Has jugado {0} min a {1}', 5, 'Zelda {0}'), 'You played Zelda {0} for 5 min')
  assert.equal(t('Un texto sin traducir'), 'Un texto sin traducir')
  assert.equal(locale(), 'en-US')
})
