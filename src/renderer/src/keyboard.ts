import { t } from '../../shared/i18n.ts'
import { padLabel } from './pad.ts'
/**
 * Teclado en pantalla para escribir con el mando: se abre con A sobre un campo de texto.
 * Cada tecla escribe en el campo al momento (las búsquedas se filtran mientras escribes).
 * Con el mando: A pulsa la tecla marcada, X borra, Y pone un espacio, Start o B cierran.
 * Se recorre con la cruceta como el resto de la interfaz (pad.ts limita el foco a [data-pad-modal]).
 */

const ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'ñ'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm', ',', '.', '-']
]
/** Con Símbolos se cambian las letras por estos (mismas posiciones). */
const SYMBOLS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['á', 'é', 'í', 'ó', 'ú', 'ü', '¿', '?', '¡', '!'],
  ['@', '#', '&', '(', ')', ':', ';', '"', "'", '/'],
  ['+', '=', '_', '*', '%', '$', '€', ':', '/', '~']
]

/** Escribe en un input de React: el valor se pone con el setter nativo y se avisa con «input». */
export function setFieldValue(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

/** Aplica una tecla al texto: devuelve el texto nuevo. */
export function applyKey(text: string, key: string, max = 200): string {
  if (key === 'borrar') return [...text].slice(0, -1).join('')
  if (key === 'vaciar') return ''
  if (key === 'espacio') return text.length >= max ? text : `${text} `
  return [...text].length >= max ? text : text + key
}

export function openKeyboard(input: HTMLInputElement | HTMLTextAreaElement): void {
  document.querySelector('[data-pad-modal]')?.remove()
  const max = input.maxLength > 0 ? input.maxLength : 200
  let upper = false
  let symbols = false

  const overlay = document.createElement('div')
  overlay.className = 'osk'
  overlay.dataset.padModal = ''
  const panel = document.createElement('div')
  panel.className = 'osk-panel'
  panel.setAttribute('role', 'dialog')
  panel.setAttribute('aria-label', t('Teclado en pantalla'))

  const label = input.getAttribute('aria-label') || input.placeholder || t('Escribe')
  const title = document.createElement('div')
  title.className = 'osk-title'
  title.textContent = label
  const preview = document.createElement('div')
  preview.className = 'osk-preview'
  preview.setAttribute('aria-live', 'polite')
  const caret = document.createElement('span')
  caret.className = 'osk-caret'

  const grid = document.createElement('div')
  grid.className = 'osk-keys'

  const render = () => {
    preview.textContent = input.value
    if (!input.value) {
      const ph = document.createElement('span')
      ph.className = 'osk-placeholder'
      ph.textContent = input.placeholder || ''
      preview.append(ph)
    }
    preview.append(caret)
    const keys = grid.querySelectorAll<HTMLButtonElement>('button[data-char]')
    const set = symbols ? SYMBOLS : ROWS
    keys.forEach((b) => {
      const [r, c] = b.dataset.char!.split(',').map(Number)
      const ch = set[r][c]
      b.textContent = upper ? ch.toUpperCase() : ch
    })
    shift.setAttribute('aria-pressed', String(upper))
    sym.textContent = symbols ? 'abc' : '?123'
  }

  const type = (key: string) => {
    const next = applyKey(input.value, key, max)
    if (next !== input.value) setFieldValue(input, next)
    // La mayúscula es para una letra, como en los móviles.
    if (upper && key.length === 1) upper = false
    render()
  }

  const close = () => {
    overlay.remove()
    if (document.contains(input)) input.focus({ preventScroll: true })
  }

  const key = (text: string, onPress: () => void, cls = '', wide = 1) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = `osk-key ${cls}`.trim()
    b.textContent = text
    b.style.gridColumn = `span ${wide}`
    // Sin robar el foco al hacer clic con el ratón (el foco marca la tecla para el mando).
    b.addEventListener('mousedown', (e) => e.preventDefault())
    b.addEventListener('click', onPress)
    grid.append(b)
    return b
  }

  ROWS.forEach((row, r) =>
    row.forEach((_, c) => {
      const b = key('', () => type(b.textContent ?? ''))
      b.dataset.char = `${r},${c}`
    })
  )
  const shift = key(t('⇧ Mayús'), () => {
    upper = !upper
    render()
  }, 'osk-fn', 2)
  const sym = key('?123', () => {
    symbols = !symbols
    render()
  }, 'osk-fn', 2)
  key(t('Espacio'), () => type('espacio'), 'osk-space', 3)
  key('⌫', () => type('borrar'), 'osk-fn', 1)
  key(t('Aceptar'), close, 'osk-ok', 2)

  const help = document.createElement('div')
  help.className = 'osk-help'
  help.innerHTML =
    ([[0, t('Tecla')], [2, t('Borrar')], [3, t('Espacio')], [1, t('Cerrar')]] as const)
      .map(([slot, label]) => `<span><b class="pad-key">${padLabel(slot)}</b>${label}</span>`)
      .join('')

  panel.append(title, preview, grid, help)
  overlay.append(panel)

  overlay.addEventListener('padback', close)
  overlay.addEventListener('padbutton', (e) => {
    const i = (e as CustomEvent<number>).detail
    if (i === 2) type('borrar')
    else if (i === 3) type('espacio')
    else if (i === 9) close()
  })
  overlay.addEventListener('mousedown', (e) => e.target === overlay && close())
  // Con un teclado de verdad también se puede escribir aquí; Esc e Intro cierran.
  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      close()
    } else if (e.key === 'Backspace') {
      e.preventDefault()
      type('borrar')
    } else if (e.key.length === 1 && !e.ctrlKey && !e.altKey) {
      e.preventDefault()
      type(e.key === ' ' ? 'espacio' : e.key)
    }
  })

  document.body.append(overlay)
  render()
  grid.querySelector<HTMLButtonElement>('button[data-char="1,0"]')?.focus()
}
