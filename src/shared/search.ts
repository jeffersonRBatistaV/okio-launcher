/**
 * Texto listo para comparar en los buscadores: sin tildes, ™/®, apóstrofos ni puntuación.
 * «The Legend of Zelda™: Link’s Awakening» → «the legend of zelda links awakening».
 */
export function searchKey(s: string): string {
  return s
    .replace(/[™®©℠]/g, '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’‘ʼ`´]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** Prepara una búsqueda y devuelve la función que dice si un texto la cumple. Sin texto, cumplen todos. */
export function searchMatcher(query: string): (text: string) => boolean {
  const key = searchKey(query)
  // Solo signos («™», «?»): no hay nada que coincida.
  if (!key) return () => !query.trim()
  const terms = key.split(' ')
  const joined = terms.join('')
  return (text) => {
    const hay = searchKey(text)
    // Todas las palabras, en cualquier orden, o lo mismo escrito junto («spiderman» y «Spider-Man»).
    return terms.every((t) => hay.includes(t)) || (joined.length >= 4 && hay.replaceAll(' ', '').includes(joined))
  }
}
