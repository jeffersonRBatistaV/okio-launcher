import { test } from 'node:test'
import assert from 'node:assert/strict'
import { catalogOf, packageToMeta } from '../src/main/homebrew.ts'

test('catalogOf: juegos y emuladores en su catálogo; demos y curiosidades juntas', () => {
  assert.equal(catalogOf('game'), 'game')
  assert.equal(catalogOf('emu'), 'emu')
  for (const c of ['concept', 'demo', 'legacy', 'misc', '_misc', 'n/a']) assert.equal(catalogOf(c), 'concept')
})

test('catalogOf: herramientas de consola, temas y sin categoría quedan fuera', () => {
  for (const c of ['tool', 'advanced', 'theme', undefined]) assert.equal(catalogOf(c), undefined)
})

test('packageToMeta: el género es el nombre del catálogo', () => {
  assert.deepEqual(packageToMeta({ name: 'Donut', category: '_misc' }).genres, ['Demos y curiosidades'])
})
