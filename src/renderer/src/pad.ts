import { useEffect, useRef, useState } from 'react'
import { buttonOrder, defaultPadConfig, PAD_BUTTONS, type PadConfig } from '../../shared/pad-config.ts'
import { openKeyboard } from './keyboard.ts'
import { playSound, type Sound } from './sounds.ts'

/** Okio de pruebas fuera de pantalla (?nopads): no lee los mandos, que serían los de quien esté jugando. */
const NO_PADS = typeof location !== 'undefined' && new URLSearchParams(location.search).has('nopads')

/**
 * Navegación con mando y con las flechas del teclado.
 * El foco salta al elemento más cercano en la dirección pedida (navegación espacial),
 * así funciona en todas las páginas sin que cada una lo programe.
 *
 * Botones (distribución estándar del navegador, por posición):
 *   abajo = aceptar (A en Xbox), derecha = atrás (B), izquierda = ficha (X), arriba = buscar (Y),
 *   LB / RB = sección anterior / siguiente, cruceta o stick izquierdo = moverse.
 */
export type Dir = 'up' | 'down' | 'left' | 'right'

const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function visible(el: HTMLElement): boolean {
  if (el.closest('[aria-hidden="true"], [inert]')) return false
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'
}

/** Mejor candidato en una dirección: cerca en el eje pedido y alineado en el otro. Exportada para las pruebas. */
export function pickNext(from: DOMRect, candidates: { el: HTMLElement; rect: DOMRect }[], dir: Dir): HTMLElement | null {
  const horizontal = dir === 'left' || dir === 'right'
  const sign = dir === 'right' || dir === 'down' ? 1 : -1
  let best: HTMLElement | null = null
  let bestScore = Infinity
  for (const { el, rect } of candidates) {
    // Distancia en el eje pedido, de borde a borde, y desvío en el eje perpendicular.
    const gap = horizontal
      ? sign > 0
        ? rect.left - from.right
        : from.left - rect.right
      : sign > 0
        ? rect.top - from.bottom
        : from.top - rect.bottom
    const centerGap = horizontal
      ? sign * (rect.left + rect.width / 2 - (from.left + from.width / 2))
      : sign * (rect.top + rect.height / 2 - (from.top + from.height / 2))
    if (centerGap <= 1) continue
    const overlap = horizontal
      ? Math.min(rect.bottom, from.bottom) - Math.max(rect.top, from.top)
      : Math.min(rect.right, from.right) - Math.max(rect.left, from.left)
    const inBeam = overlap > 0
    // Solo lo alineado puede montarse un poco sobre el elemento actual (portadas agrandadas).
    // Lo que está en diagonal tiene que empezar de verdad más allá: si no, desde una tarjeta
    // «derecha» saltaba al chip de encima, que asoma unos píxeles a la derecha.
    if (gap < (inBeam ? -Math.min(rect.width, rect.height) / 2 : -2)) continue
    // Izquierda y derecha no cambian de fila salvo que lo de al lado esté claramente más de lado que
    // arriba o abajo: al final de una fila de chips, «derecha» no baja en diagonal a una tarjeta.
    if (horizontal && !inBeam && gap < Math.max(rect.top - from.bottom, from.top - rect.bottom)) continue
    const off = horizontal
      ? Math.abs(rect.top + rect.height / 2 - (from.top + from.height / 2))
      : Math.abs(rect.left + rect.width / 2 - (from.left + from.width / 2))
    // Lo alineado siempre parte con ventaja; el desvío lateral pesa poco, para que lo cercano y algo
    // desplazado gane a lo alineado pero lejano (desde «Eliminar juego», arriba lleva a «Jugar»).
    const score = Math.max(0, gap) + (inBeam ? 0 : 40 + off * 0.3)
    if (score < bestScore) {
      bestScore = score
      best = el
    }
  }
  return best
}

function isTyping(el: Element | null): boolean {
  if (!el) return false
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true
  return el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'range'].includes(el.type)
}

function focusEl(el: HTMLElement): void {
  el.focus({ preventScroll: true })
  // La fila de Inicio se desplaza ella sola (Home.keepVisible); aquí solo el resto.
  if (!el.closest('.shelf')) el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
}

/** Mueve el foco; devuelve false si no hay nada en esa dirección. */
/**
 * Con mando o teclado, al cambiar de pantalla el foco va al elemento principal ([data-autofocus]
 * o lo primero del contenido), para que no haya que pulsar una vez "en vacío".
 */
export function focusDefault(): void {
  if (!document.body.classList.contains('pad-nav')) return
  const active = document.activeElement
  if (active && active !== document.body && document.contains(active)) return
  const first = defaultTarget([...document.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible))
  if (first) focusEl(first)
}

/** Dónde empieza el foco en una pantalla: mejor un juego o un botón que un campo de texto (con mando no se escribe). */
function defaultTarget(all: HTMLElement[]): HTMLElement | undefined {
  const picker = document.querySelector<HTMLElement>('[data-pad-modal]')
  if (picker) return all.find((el) => picker.contains(el) && el.matches('[aria-selected="true"]')) ?? all.find((el) => picker.contains(el))
  const inContent = all.filter((el) => el.closest('.content'))
  return (
    document.querySelector<HTMLElement>('[data-autofocus]') ??
    // En una ficha, la acción principal (Jugar, Comprar, Descargar), no los juegos parecidos del final.
    inContent.find((el) => el.matches('.play')) ??
    inContent.find((el) => el.matches('.card, .tile')) ??
    inContent.find((el) => !el.matches('input, select, textarea')) ??
    inContent[0]
  )
}

export function moveFocus(dir: Dir): boolean {
  // Un visor abierto (data-pad-trap) se queda las direcciones.
  const trap = document.querySelector<HTMLElement>('[data-pad-trap]')
  if (trap) {
    trap.dispatchEvent(new CustomEvent('padmove', { detail: dir }))
    return true
  }
  const active = document.activeElement as HTMLElement | null
  // Con un selector abierto (data-pad-modal) el foco no sale de él.
  const modal = document.querySelector<HTMLElement>('[data-pad-modal]')
  const all = [...document.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => visible(el) && (!modal || modal.contains(el)))
  if (!active || active === document.body || !all.includes(active)) {
    const first = defaultTarget(all)
    if (first) focusEl(first)
    return !!first
  }
  // Atajo explícito: data-nav-down=".selector" (y up/left/right) manda el foco a ese elemento.
  const forced = active.dataset[`nav${dir[0].toUpperCase()}${dir.slice(1)}`]
  // data-nav-right="none": en esa dirección no hay nada (p. ej. al final de la fila de juegos).
  if (forced === 'none') return false
  const target = forced ? document.querySelector<HTMLElement>(forced) : null
  if (target && visible(target)) {
    focusEl(target)
    return true
  }
  const from = active.getBoundingClientRect()
  const pick = (els: HTMLElement[]) =>
    pickNext(
      from,
      els.filter((el) => el !== active).map((el) => ({ el, rect: el.getBoundingClientRect() })),
      dir
    )
  // Primero dentro de la misma zona (contenido o barra superior): lo que se ha desplazado bajo la
  // barra sigue estando «arriba» y no debe perder frente a los botones de la barra.
  const zone = active.closest('.content, .appbar')
  // Al salir del contenido por arriba se pasa por las subpestañas (Tienda, Ajustes) antes que por la barra.
  const sub = dir === 'up' && zone?.matches('.content') ? document.querySelector<HTMLElement>('.subtabs [aria-selected="true"]') : null
  let next =
    (zone && pick(all.filter((el) => zone.contains(el)))) || (sub && all.includes(sub) ? sub : null) || pick(all)
  if (!next) return false
  // Al entrar en una fila de pestañas desde fuera se cae en la pestaña elegida, no en la que esté más cerca.
  const tabs = next.closest('[role="tablist"]')
  if (tabs && !tabs.contains(active)) {
    const selected = tabs.querySelector<HTMLElement>('[aria-selected="true"]')
    if (selected && all.includes(selected)) next = selected
  }
  focusEl(next)
  return true
}

/**
 * Los desplegables nativos de Windows no responden al mando: con A se abre en su lugar esta lista,
 * que se recorre con la cruceta como el resto de la interfaz. A elige, B cierra sin cambiar nada.
 */
export function openSelectPicker(select: HTMLSelectElement): void {
  document.querySelector('[data-pad-modal]')?.remove()
  const overlay = document.createElement('div')
  overlay.className = 'pad-picker'
  overlay.dataset.padModal = ''
  const list = document.createElement('div')
  list.className = 'pad-picker-list'
  list.setAttribute('role', 'listbox')
  const label = select.closest('label')?.textContent?.trim() || select.getAttribute('aria-label') || select.title
  if (label) {
    const h = document.createElement('div')
    h.className = 'pad-picker-title'
    h.textContent = label
    list.append(h)
  }
  const close = (refocus = true) => {
    overlay.remove()
    if (refocus && document.contains(select)) select.focus({ preventScroll: true })
  }
  for (const opt of select.options) {
    if (opt.disabled) continue
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'pad-picker-option'
    b.setAttribute('role', 'option')
    b.setAttribute('aria-selected', String(opt.selected))
    b.textContent = opt.textContent
    b.addEventListener('click', () => {
      if (select.value !== opt.value) {
        // React escucha el evento «change»; el valor se pone con el setter nativo para que lo note.
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(select, opt.value)
        select.dispatchEvent(new Event('change', { bubbles: true }))
      }
      close()
    })
    list.append(b)
  }
  overlay.append(list)
  overlay.addEventListener('padback', () => close())
  overlay.addEventListener('mousedown', (e) => e.target === overlay && close())
  // Esc cierra solo la lista (sin que App lo tome como «atrás» y cierre también la ficha).
  overlay.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return
    e.stopPropagation()
    close()
  })
  document.body.append(overlay)
  const current = list.querySelector<HTMLElement>('[aria-selected="true"]') ?? list.querySelector<HTMLElement>('button')
  current?.focus()
  current?.scrollIntoView({ block: 'center' })
}

/** El sonido de un elemento al pulsarlo: data-sound="play" en Jugar, "open" en el resto. */
function soundOf(el: Element | null): Sound {
  const s = el?.closest<HTMLElement>('[data-sound]')?.dataset.sound
  return s === 'play' || s === 'back' || s === 'move' || s === 'select' ? s : 'open'
}

export interface PadHandlers {
  onBack: () => void
  onTab: (delta: number) => void
  onSecondary: (el: HTMLElement | null) => void
  onSearch: () => void
  /** L3 (clic del stick izquierdo): un juego al azar. */
  onRandom?: () => void
}

/** Última vez que se tocó el mando (ms, reloj de performance), para el salvapantallas. */
let padActivity = 0
export function padActivityAt(): number {
  return padActivity
}

/**
 * Mientras hay un interceptor (el salvapantallas), cualquier pulsación solo lo llama a él:
 * la pulsación que despierta la pantalla no hace nada más.
 */
let interceptor: (() => void) | null = null
export function setPadInterceptor(fn: (() => void) | null): void {
  interceptor = fn
}

/** Botones elegidos en Ajustes → Mandos: de qué botón físico se lee cada uno de los de fábrica. */
let order = buttonOrder(defaultPadConfig().map)
let orderChanged = false
export function setPadMap(map: PadConfig['map']): void {
  const next = buttonOrder(map)
  if (next.join() === order.join()) return
  order = next
  orderChanged = true
}

/** Nombre del botón que hace ahora lo del botón de fábrica `slot` (0 = aceptar, 1 = atrás…). */
export function padLabel(slot: number): string {
  return PAD_BUTTONS[order[slot]]
}

/** Mientras se elige un botón en Ajustes, la siguiente pulsación (botón físico) va solo a esta función. */
let capture: ((button: number) => void) | null = null
export function setPadCapture(fn: ((button: number) => void) | null): void {
  capture = fn
}

/** Campos de texto que se rellenan con el teclado en pantalla al pulsar A. */
export function isTextField(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled
  return el instanceof HTMLInputElement && ['text', 'search', 'url', ''].includes(el.type) && !el.readOnly && !el.disabled
}

function setPadMode(on: boolean): void {
  document.body.classList.toggle('pad-nav', on)
}

/** Engancha mando y flechas. Devuelve si hay un mando conectado (para mostrar las ayudas). */
export function usePad(handlers: PadHandlers): boolean {
  const [connected, setConnected] = useState(false)
  const h = useRef(handlers)
  h.current = handlers

  // Teclado: flechas para moverse (salvo escribiendo), ratón para salir del modo mando.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dir = ({ ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' } as const)[e.key as string]
      if (!dir || e.altKey || e.ctrlKey) return
      // Escribiendo, izquierda y derecha mueven el cursor; arriba y abajo salen de un campo de una línea
      // o de un desplegable (con A o Intro se abre y ahí sí se elige con las flechas).
      const typing = document.activeElement
      const vertical = dir === 'up' || dir === 'down'
      if (isTyping(typing) && !((typing instanceof HTMLInputElement || typing instanceof HTMLSelectElement) && vertical)) return
      e.preventDefault()
      setPadMode(true)
      // Contra un borde, un golpe sordo; con la tecla mantenida, solo la primera vez.
      if (moveFocus(dir)) playSound('move')
      else if (!e.repeat) playSound('bump')
    }
    const onMouse = () => setPadMode(false)
    // Rueda del ratón en filas horizontales marcadas con data-wheel-x (Inicio, sin barras de desplazamiento):
    // la rueda vertical las mueve de lado.
    const onWheel = (e: WheelEvent) => {
      const row = (e.target as Element | null)?.closest<HTMLElement>('[data-wheel-x]')
      if (!row || Math.abs(e.deltaX) > Math.abs(e.deltaY) || row.scrollWidth <= row.clientWidth) return
      e.preventDefault()
      row.scrollBy({ left: e.deltaY * (e.deltaMode === 1 ? 40 : 1) })
    }
    window.addEventListener('wheel', onWheel, { passive: false })
    // Con el ratón, solo suenan los botones marcados (Jugar, abrir…), no cada clic.
    const onClick = (e: MouseEvent) => {
      const marked = (e.target as Element | null)?.closest('[data-sound]')
      if (marked && e.detail > 0) playSound(soundOf(marked))
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousemove', onMouse)
    window.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousemove', onMouse)
      window.removeEventListener('wheel', onWheel)
      window.removeEventListener('click', onClick, true)
    }
  }, [])

  // Mando: se lee en cada fotograma; las direcciones se repiten si se mantienen pulsadas.
  useEffect(() => {
    let raf = 0
    const prev = new Map<number, boolean>()
    // 'blocked': se volvió de Eden con una dirección pulsada; espera a que se suelte.
    let held: Dir | 'blocked' | null = null
    let nextRepeat = 0
    let rawPrev: boolean[] = []

    // Se combinan todos los mandos conectados: en Windows suele haber mandos virtuales
    // (Steam, DS4Windows, ViGEm…) que ocupan el primer hueco y no envían nada.
    type Pad = { buttons: { pressed: boolean }[]; axes: number[] }
    const pressed = (pad: Pad, i: number) => !!pad.buttons[i]?.pressed
    const merge = (pads: Gamepad[]): Pad => {
      const buttons: { pressed: boolean }[] = []
      const axes: number[] = []
      for (const p of pads) {
        p.buttons.forEach((b, i) => {
          buttons[i] = { pressed: !!buttons[i]?.pressed || b.pressed }
        })
        p.axes.forEach((a, i) => {
          if (Math.abs(a) > Math.abs(axes[i] ?? 0)) axes[i] = a
        })
      }
      return { buttons, axes }
    }
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      const pads = NO_PADS ? [] : [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p && p.connected)
      const any = pads.length > 0
      setConnected((c) => (c === any ? c : any))
      if (!any) return
      const raw = merge(pads)
      const rawNow = Array.from({ length: raw.buttons.length }, (_, i) => pressed(raw, i))
      const rawFresh = rawNow.findIndex((b, i) => b && !rawPrev[i])
      rawPrev = rawNow
      const pad: Pad = { buttons: order.map((i) => ({ pressed: pressed(raw, i) })), axes: raw.axes }
      // Recién cambiados los botones, lo que siga pulsado no cuenta como pulsación nueva.
      if (orderChanged) {
        orderChanged = false
        pad.buttons.forEach((b, i) => prev.set(i, b.pressed))
      }
      // Sin foco (Eden delante) se apunta el estado sin actuar: así, al volver a Okio, los botones
      // que siguen pulsados desde el juego (el que lo cerró, Back + Start…) no cuentan como pulsación nueva.
      if (!document.hasFocus()) {
        pad.buttons.forEach((b, i) => prev.set(i, !!b?.pressed))
        held = 'blocked'
        return
      }
      if (held === 'blocked') {
        const ax0 = pad.axes[0] ?? 0
        const ay0 = pad.axes[1] ?? 0
        const still = [12, 13, 14, 15].some((i) => pressed(pad, i)) || Math.abs(ax0) > 0.55 || Math.abs(ay0) > 0.55
        if (still) {
          pad.buttons.forEach((b, i) => prev.set(i, !!b?.pressed))
          return
        }
        held = null
      }

      const active = pad.buttons.some((b) => b?.pressed) || pad.axes.some((a) => Math.abs(a) > 0.3)
      if (active) padActivity = now

      const edge = (i: number) => {
        const now = pressed(pad, i)
        const was = prev.get(i) ?? false
        prev.set(i, now)
        return now && !was
      }

      if (capture) {
        pad.buttons.forEach((b, i) => prev.set(i, b.pressed))
        held = 'blocked'
        if (rawFresh >= 0) capture(rawFresh)
        return
      }

      if (interceptor) {
        const fresh = pad.buttons.some((b, i) => b?.pressed && !prev.get(i)) || Math.abs(pad.axes[0] ?? 0) > 0.55 || Math.abs(pad.axes[1] ?? 0) > 0.55
        pad.buttons.forEach((b, i) => prev.set(i, !!b?.pressed))
        if (fresh) {
          interceptor()
          // Lo que siga pulsado al despertar no cuenta hasta soltarlo.
          held = 'blocked'
        }
        return
      }

      // Stick derecho: desplaza la página (para leer descripciones largas, donde no hay nada que enfocar).
      const sy = pad.axes[3] ?? 0
      if (Math.abs(sy) > 0.2) {
        const page = document.querySelector<HTMLElement>('.content')
        page?.scrollBy({ top: Math.sign(sy) * (Math.abs(sy) - 0.2) * 28 })
      }

      const ax = pad.axes[0] ?? 0
      const ay = pad.axes[1] ?? 0
      const dir: Dir | null =
        pressed(pad, 12) || ay < -0.55 ? 'up'
        : pressed(pad, 13) || ay > 0.55 ? 'down'
        : pressed(pad, 14) || ax < -0.55 ? 'left'
        : pressed(pad, 15) || ax > 0.55 ? 'right'
        : null
      if (dir !== held) {
        held = dir
        nextRepeat = now + 380
        if (dir) {
          setPadMode(true)
          // Contra un borde, un golpe sordo (solo al pulsar, no mientras se mantiene).
          playSound(moveFocus(dir) ? 'move' : 'bump')
        }
      } else if (dir && now >= nextRepeat) {
        nextRepeat = now + 120
        if (moveFocus(dir)) playSound('move')
      }

      if (edge(0)) {
        setPadMode(true)
        const el = document.activeElement as HTMLElement | null
        if (el && el !== document.body) {
          playSound(el instanceof HTMLSelectElement ? 'select' : soundOf(el))
          if (el instanceof HTMLSelectElement) openSelectPicker(el)
          else if (isTextField(el)) openKeyboard(el)
          else if (el instanceof HTMLInputElement && el.type !== 'checkbox') el.focus()
          else el.click()
        } else moveFocus('down')
      }
      if (edge(1)) {
        playSound('back')
        const trap = document.querySelector('[data-pad-modal], [data-pad-trap]')
        if (trap) trap.dispatchEvent(new CustomEvent('padback'))
        else h.current.onBack()
      }
      // Con un selector abierto, X, Y, L y R no hacen nada (no se cambia de pantalla por debajo);
      // el teclado en pantalla los usa (X borra, Y espacio, Start acepta).
      const modalEl = document.querySelector('[data-pad-modal]')
      const modal = !!modalEl
      const x = edge(2)
      const y = edge(3)
      const start = edge(9)
      if (modalEl)
        for (const [i, hit] of [[2, x], [3, y], [9, start]] as const) if (hit) modalEl.dispatchEvent(new CustomEvent('padbutton', { detail: i }))
      if (edge(10) && !modal) h.current.onRandom?.()
      if (x && !modal) h.current.onSecondary(document.activeElement as HTMLElement | null)
      if (y && !modal) h.current.onSearch()
      if (edge(4) && !modal) {
        playSound('tab')
        h.current.onTab(-1)
      }
      if (edge(5) && !modal) {
        playSound('tab')
        h.current.onTab(1)
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  return connected
}
