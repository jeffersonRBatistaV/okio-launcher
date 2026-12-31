import { EN } from './en.ts'

/** Idiomas de la interfaz. Los textos del código están en español y el inglés sale de en.ts. */
export type Lang = 'en' | 'es'
export const LANGS: { id: Lang; name: string }[] = [
  { id: 'en', name: 'English' },
  { id: 'es', name: 'Español' }
]
/** Idioma de la app mientras no se elija otro en Ajustes. */
export const DEFAULT_LANG: Lang = 'en'

export function isLang(v: unknown): v is Lang {
  return v === 'en' || v === 'es'
}

/** Las ventanas reciben el idioma en su dirección (?lang=en): así ya se sabe antes de pintar nada. */
function initialLang(): Lang {
  const search = (globalThis as { location?: { search?: string } }).location?.search
  const q = search ? new URLSearchParams(search).get('lang') : null
  return isLang(q) ? q : 'es'
}

let lang: Lang = initialLang()

export function setLang(next: Lang): void {
  lang = next
}

export function getLang(): Lang {
  return lang
}

/** Para fechas y números. */
export function locale(): string {
  return lang === 'en' ? 'en-US' : 'es'
}

/** Traduce un texto escrito en español; {0}, {1}… se cambian por los valores. */
export function t(es: string, ...values: unknown[]): string {
  const text = lang === 'en' ? (EN[es] ?? es) : es
  return values.length ? text.replace(/\{(\d+)\}/g, (m, i) => (Number(i) < values.length ? String(values[Number(i)]) : m)) : text
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Patrón que reconoce un texto con {0}, {1}…; null si no lleva valores o casi no tiene texto fijo. */
function pattern(text: string): RegExp | null {
  if (!/\{\d+\}/.test(text) || text.replace(/\{\d+\}/g, '').trim().length < 4) return null
  const seen = new Set<string>()
  const src = text
    .split(/(\{\d+\})/)
    .map((part) => {
      const m = /^\{(\d+)\}$/.exec(part)
      if (!m) return escapeRe(part)
      if (seen.has(m[1])) return `\\k<v${m[1]}>`
      seen.add(m[1])
      return `(?<v${m[1]}>[\\s\\S]*?)`
    })
    .join('')
  return new RegExp(`^${src}$`)
}

/**
 * Vuelve a traducir un texto que se guardó ya traducido (en español o en inglés), p. ej. el error de
 * una descarga guardado con el idioma de entonces. Si no es un texto conocido se devuelve igual.
 */
export function retranslate(text: string): string {
  const key = `${lang}\u0000${text}`
  let out = retranslated.get(key)
  if (out === undefined) {
    out = findTranslation(text)
    if (retranslated.size > 500) retranslated.clear()
    retranslated.set(key, out)
  }
  return out
}

const retranslated = new Map<string, string>()
let patterns: [string, RegExp][] | null = null

function findTranslation(text: string): string {
  if (text in EN) return t(text)
  for (const [es, en] of Object.entries(EN)) {
    if (en === text) return t(es)
  }
  patterns ??= Object.entries(EN).flatMap(([es, en]) =>
    [pattern(es), pattern(en)].filter((p): p is RegExp => !!p).map((p): [string, RegExp] => [es, p])
  )
  for (const [es, p] of patterns) {
    const groups = p.exec(text)?.groups
    if (!groups) continue
    const n = Math.max(...Object.keys(groups).map((k) => Number(k.slice(1)))) + 1
    return t(es, ...Array.from({ length: n }, (_, i) => groups[`v${i}`] ?? `{${i}}`))
  }
  return text
}
