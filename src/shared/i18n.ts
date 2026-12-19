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
