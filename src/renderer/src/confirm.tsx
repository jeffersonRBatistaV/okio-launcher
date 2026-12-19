import { getLang, t } from '../../shared/i18n.ts'
import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/m-plus-rounded-1c/500.css'
import '@fontsource/m-plus-rounded-1c/700.css'
import { buttonOrder, defaultPadConfig, PAD_BUTTONS } from '../../shared/pad-config.ts'
import './confirm.css'

const params = new URLSearchParams(location.search)
const via = params.get('via') === 'keys' ? 'keys' : 'pad'
const name = params.get('name') ?? ''

type Choice = 'stop' | 'stay'

/**
 * «¿Cerrar el juego?» encima de Eden. Se responde con el mando (A confirma el botón marcado,
 * B sigue jugando, izquierda/derecha cambian), con el teclado (Enter, Esc, flechas) o con el ratón.
 */
function Confirm() {
  const [choice, setChoice] = useState<Choice>('stop')
  const [busy, setBusy] = useState(false)
  const choiceRef = useRef(choice)
  choiceRef.current = choice
  const busyRef = useRef(false)
  const [map, setMap] = useState(defaultPadConfig().map)
  const orderRef = useRef<number[]>([])
  orderRef.current = buttonOrder(map)

  // Los botones de aceptar y atrás que se hayan elegido en Ajustes → Mandos.
  useEffect(() => {
    window.api.getSettings().then((s) => setMap(s.pad.map), () => {})
  }, [])

  async function answer(c: Choice) {
    if (busyRef.current) return
    if (c === 'stay') {
      busyRef.current = true
      await window.api.cancelStopGame()
      return
    }
    busyRef.current = true
    setBusy(true)
    // Okio cierra esta ventana cuando Eden termina de cerrarse.
    await window.api.stopGame()
  }

  // Teclado
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') answer('stay')
      else if (e.key === 'Enter' || e.key === ' ') answer(choiceRef.current)
      else if (e.key === 'ArrowLeft') setChoice('stop')
      else if (e.key === 'ArrowRight') setChoice('stay')
      else if (e.key === 'Tab') setChoice((c) => (c === 'stop' ? 'stay' : 'stop'))
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Mando: todos los conectados combinados. Lo que ya estaba pulsado al abrir (Back + Start) no cuenta.
  useEffect(() => {
    let raf = 0
    let prev: boolean[] | null = null
    let prevDir = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const pads = [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p && p.connected)
      if (!pads.length) return
      const now: boolean[] = []
      let ax = 0
      for (const p of pads) {
        p.buttons.forEach((b, i) => (now[i] = !!now[i] || b.pressed))
        if (Math.abs(p.axes[0] ?? 0) > Math.abs(ax)) ax = p.axes[0] ?? 0
      }
      const dir = now[14] || ax < -0.55 ? -1 : now[15] || ax > 0.55 ? 1 : 0
      if (prev) {
        const edge = (slot: number) => {
          const i = orderRef.current[slot]
          return !!now[i] && !prev![i]
        }
        if (edge(0)) answer(choiceRef.current)
        else if (edge(1)) answer('stay')
        if (dir !== prevDir && dir) setChoice(dir < 0 ? 'stop' : 'stay')
      }
      prev = now
      prevDir = dir
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  const keyStop = via === 'pad' ? PAD_BUTTONS[map.accept] : 'Enter'
  const keyStay = via === 'pad' ? PAD_BUTTONS[map.back] : 'Esc'

  return (
    <div className="card" role="alertdialog" aria-labelledby="t" aria-describedby="d">
      <h1 id="t">{t('¿Cerrar el juego?')}</h1>
      <p id="d">
        {name ? <b>{name}</b> : t('El juego')} {t('se cerrará y volverás a Okio. Lo que no hayas guardado se perderá.')}
      </p>
      <div className="actions">
        <button
          type="button"
          className={`stop${choice === 'stop' ? ' on' : ''}`}
          disabled={busy}
          onMouseEnter={() => setChoice('stop')}
          onClick={() => answer('stop')}
        >
          {busy ? t('Cerrando…') : t('Cerrar el juego')}
          {!busy && <kbd className={via}>{choice === 'stop' ? keyStop : ''}</kbd>}
        </button>
        <button
          type="button"
          className={`stay${choice === 'stay' ? ' on' : ''}`}
          disabled={busy}
          onMouseEnter={() => setChoice('stay')}
          onClick={() => answer('stay')}
        >
          {t('Seguir jugando')}
          {!busy && <kbd className={via}>{choice === 'stay' ? keyStop : keyStay}</kbd>}
        </button>
      </div>
    </div>
  )
}

document.documentElement.lang = getLang()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Confirm />
  </StrictMode>
)
