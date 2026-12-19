import assert from 'node:assert/strict'
import { test } from 'node:test'
import { searchKey, searchMatcher } from '../src/shared/search.ts'

const ZELDA = 'The Legend of Zelda™: Link’s Awakening'

test('searchKey quita símbolos, tildes y apóstrofos', () => {
  assert.equal(searchKey(ZELDA), 'the legend of zelda links awakening')
  assert.equal(searchKey('Pokémon™: Let\'s Go, Pikachu!'), 'pokemon lets go pikachu')
})

test('searchMatcher encuentra el juego se escriba como se escriba', () => {
  for (const q of ['links awakening', "link's awakening", 'link’s', 'zelda: link', 'awakening zelda', 'ZELDA™', ''])
    assert.ok(searchMatcher(q)(ZELDA), q)
  assert.ok(searchMatcher('pokemon')('Leyendas Pokémon™: Z-A'))
  assert.ok(searchMatcher('spiderman')('Spider-Man'))
  assert.ok(searchMatcher('ゼルダ')('ゼルダの伝説'))
})

test('searchMatcher no devuelve lo que no es', () => {
  assert.ok(!searchMatcher('zelda kingdom')(ZELDA))
  assert.ok(!searchMatcher('™')(ZELDA))
})
