import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  criticQuery,
  matchCriticCandidate,
  parseCriticReviews,
  parseCriticSearch,
  parseCriticSummary,
  translateSentiment,
  verdictForScore
} from '../src/main/critics.ts'

test('parseCriticSearch lee la respuesta de Metacritic y normaliza la URL', () => {
  const list = parseCriticSearch({
    data: {
      items: [
        {
          type: 'game-title',
          title: 'The Legend of Zelda: Tears of the Kingdom',
          releaseDate: '2023-05-12T00:00:00.000Z',
          platforms: [{ name: 'Nintendo Switch' }],
          criticScoreSummary: { score: 96, url: '/game/zelda/critic-reviews/' }
        },
        { type: 'movie', title: 'Zelda película', criticScoreSummary: { score: 80 } },
        { type: 'game-title', title: 'Sin nota', platforms: [{ name: 'Nintendo Switch' }], criticScoreSummary: { score: 0 } }
      ]
    }
  })
  assert.equal(list.length, 2)
  assert.equal(list[0].score, 96)
  assert.deepEqual(list[0].platforms, ['Nintendo Switch'])
  assert.equal(list[0].releaseDate, '2023-05-12')
  assert.equal(list[0].url, 'https://www.metacritic.com/game/zelda/critic-reviews/')
  assert.equal(list[0].slug, 'zelda')
  assert.equal(list[1].score, null)
  assert.equal(criticQuery('Juego™ ®'), 'Juego')
})

test('matchCriticCandidate elige la ficha de Switch y español ↔ inglés por fecha', () => {
  const cand = (title: string, score: number | null, platforms: string[], releaseDate: string | null, url = '/x') => ({
    title,
    score,
    platforms,
    releaseDate,
    url,
    slug: 'juego'
  })
  const zelda = matchCriticCandidate(
    { name: 'The Legend of Zelda: Ecos de la Sabiduría', releaseDate: '2023-05-12' },
    [
      cand('The Legend of Zelda: Tears of the Kingdom', 96, ['PlayStation 5'], '2023-05-12'),
      cand('The Legend of Zelda: Breath of the Wild', 97, ['Nintendo Switch', 'Wii U'], '2017-03-03'),
      cand('The Legend of Zelda: Tears of the Kingdom', 96, ['Nintendo Switch'], '2023-05-12')
    ]
  )
  assert.equal(zelda?.title, 'The Legend of Zelda: Tears of the Kingdom')
  assert.equal(zelda?.score, 96)

  const pokemon = matchCriticCandidate(
    { name: 'Pokémon Escarlata', releaseDate: '2022-11-18' },
    [
      cand('Pokemon Scarlet / Pokemon Violet: The Hidden Treasure of Area Zero - Part 2: The Indigo Disk', 70, ['Nintendo Switch'], '2023-12-14'),
      cand('Pokemon Scarlet', 72, ['Nintendo Switch'], '2022-11-18')
    ]
  )
  assert.equal(pokemon?.title, 'Pokemon Scarlet')
  assert.equal(pokemon?.score, 72)

  const mario = matchCriticCandidate(
    { name: 'Mario Kart 8 Deluxe', releaseDate: '2017-04-28' },
    [
      cand('Mario Kart 8 Deluxe: Booster Course Pass - Wave 1', 80, ['Nintendo Switch'], '2022-03-18'),
      cand('Mario Kart 8 Deluxe', 92, ['Nintendo Switch'], '2017-04-28')
    ]
  )
  assert.equal(mario?.title, 'Mario Kart 8 Deluxe')
  assert.equal(mario?.score, 92)

  assert.equal(
    matchCriticCandidate({ name: 'Juego Inventado', releaseDate: '2020-01-01' }, [
      cand('Otra cosa', 80, ['Nintendo Switch'], '2020-01-01')
    ]),
    null
  )
})

test('parseCriticSummary lee recuento, reparto y veredicto', () => {
  const s = parseCriticSummary({
    data: {
      item: {
        criticScoreSummary: {
          score: 96,
          reviewCount: 156,
          positiveCount: 145,
          neutralCount: 5,
          negativeCount: 1,
          sentiment: 'Universal acclaim'
        }
      }
    }
  })
  assert.deepEqual(s, {
    reviewCount: 156,
    positive: 145,
    mixed: 5,
    negative: 1,
    verdict: 'Aclamación universal'
  })
  assert.equal(parseCriticSummary({ data: { item: { reviewCount: 12, sentiment: 'Weird' } } }).verdict, 'Weird')
  assert.equal(translateSentiment('Generally favorable'), 'Críticas generalmente favorables')
  assert.equal(verdictForScore(85), 'Aclamación universal')
  assert.equal(verdictForScore(50), 'Críticas mixtas')
  assert.equal(verdictForScore(10), 'Rechazo generalizado')
})

test('parseCriticReviews saca reseñas destacadas sin duplicados ni URLs no https', () => {
  const review = (quote: string, publication: string, score: number, url = '') => ({
    quote,
    publicationName: publication,
    score,
    date: '2023-05-24',
    author: '',
    url
  })
  const reviews = parseCriticReviews(
    {
      data: {
        item: {
          default: [review('Una reseña bastante larga sobre el juego.', 'Medio A', 100, 'https://medio.example/a'), review('No válida', 'Medio B', 50)],
          positive: [review('Otra reseña positiva del juego.', 'Medio A', 95), review('Tercera reseña positiva del juego.', 'Medio C', 90, 'http://inseguro.example/c')]
        }
      }
    },
    3
  )
  assert.equal(reviews.length, 3)
  assert.equal(reviews[0].publication, 'Medio A')
  assert.equal(reviews[0].url, 'https://medio.example/a')
  assert.equal(reviews[1].publication, 'Medio A')
  assert.equal(reviews[1].url, null)
  assert.equal(reviews[2].publication, 'Medio C')
  assert.equal(reviews[2].url, null)
  assert.equal(reviews[2].date, '2023-05-24')
})
