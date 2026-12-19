/**
 * Sonidos de la interfaz, sintetizados con Web Audio: no hay ficheros de audio.
 *
 * Todos son de la misma familia: un golpecito «físico» (ruido filtrado, como madera o plástico)
 * y, en los que confirman algo, una nota corta encima. Son muy breves, de ataque suave y sin graves,
 * para que se oigan sin cansar en sesiones largas con el mando.
 *
 *   move:   toc seco al mover el foco (el tono varía un poco para no sonar igual mil veces)
 *   bump:   golpe sordo al chocar contra un borde (no hay nada en esa dirección)
 *   open:   dos notas que suben: aceptar, abrir
 *   back:   dos notas que bajan: atrás, cerrar
 *   play:   tres notas brillantes: Jugar
 *   tab:    barrido corto: cambiar de sección con L / R
 *   select: «pop» al abrir una lista para elegir
 */
export type Sound = 'move' | 'bump' | 'open' | 'back' | 'play' | 'tab' | 'select'

let enabled = true
let ctx: AudioContext | null = null
let out: AudioNode | null = null
let noise: AudioBuffer | null = null
let lastMove = 0

export function setSoundsEnabled(on: boolean): void {
  enabled = on
}

/** Contexto y cadena de salida comunes: sin graves (paso alto) y sin agudos ásperos (paso bajo). */
function setup(): { ctx: AudioContext; out: AudioNode; noise: AudioBuffer } {
  if (!ctx) {
    ctx = new AudioContext()
    const high = ctx.createBiquadFilter()
    high.type = 'highpass'
    high.frequency.value = 180
    const low = ctx.createBiquadFilter()
    low.type = 'lowpass'
    low.frequency.value = 7500
    const master = ctx.createGain()
    master.gain.value = 1.3
    high.connect(low).connect(master).connect(ctx.destination)
    out = high
    // Un poco de ruido blanco, reutilizado por todos los golpecitos.
    noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.25), ctx.sampleRate)
    const data = noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  }
  if (ctx.state === 'suspended') void ctx.resume()
  return { ctx, out: out!, noise: noise! }
}

/** Envolvente con ataque suave y caída exponencial. */
function envelope(c: AudioContext, t0: number, peak: number, attack: number, dur: number): GainNode {
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(peak, t0 + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  return g
}

/** Golpecito: ruido por un filtro de banda estrecho. La frecuencia da el «material» (grave = sordo, agudo = seco). */
function tick(at: number, freq: number, dur: number, peak: number, q = 9): void {
  const { ctx: c, out: o, noise: n } = setup()
  const t0 = c.currentTime + at
  const src = c.createBufferSource()
  src.buffer = n
  const band = c.createBiquadFilter()
  band.type = 'bandpass'
  band.frequency.value = freq
  band.Q.value = q
  src.connect(band).connect(envelope(c, t0, peak, 0.002, dur)).connect(o)
  src.start(t0, Math.random() * 0.15)
  src.stop(t0 + dur + 0.02)
}

/** Nota corta; con «to» el tono se desliza hasta esa frecuencia. */
function note(at: number, freq: number, dur: number, peak: number, to?: number, type: OscillatorType = 'sine'): void {
  const { ctx: c, out: o } = setup()
  const t0 = c.currentTime + at
  const osc = c.createOscillator()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t0)
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t0 + dur * 0.8)
  osc.connect(envelope(c, t0, peak, 0.005, dur)).connect(o)
  osc.start(t0)
  osc.stop(t0 + dur + 0.02)
}

/** Barrido de ruido: el filtro recorre las frecuencias (un «fsh» corto). */
function sweep(at: number, from: number, to: number, dur: number, peak: number): void {
  const { ctx: c, out: o, noise: n } = setup()
  const t0 = c.currentTime + at
  const src = c.createBufferSource()
  src.buffer = n
  const band = c.createBiquadFilter()
  band.type = 'bandpass'
  band.Q.value = 2.5
  band.frequency.setValueAtTime(from, t0)
  band.frequency.exponentialRampToValueAtTime(to, t0 + dur)
  src.connect(band).connect(envelope(c, t0, peak, dur * 0.4, dur)).connect(o)
  src.start(t0)
  src.stop(t0 + dur + 0.02)
}

const SOUNDS: Record<Sound, () => void> = {
  move: () => {
    // Al recorrer una fila deprisa, cada toc sale un pelín distinto y algo más bajo.
    const now = performance.now()
    const fast = now - lastMove < 200
    lastMove = now
    const vary = 1 + (Math.random() - 0.5) * 0.08
    tick(0, 2300 * vary, 0.035, fast ? 0.32 : 0.42)
    note(0, 1750 * vary, 0.03, fast ? 0.018 : 0.024)
  },
  bump: () => {
    tick(0, 420, 0.07, 0.5, 5)
    note(0, 230, 0.08, 0.05, 180)
  },
  open: () => {
    tick(0, 3000, 0.025, 0.3)
    note(0, 880, 0.07, 0.07)
    note(0.045, 1175, 0.09, 0.07)
  },
  back: () => {
    tick(0, 1900, 0.025, 0.3)
    note(0, 784, 0.07, 0.065)
    note(0.04, 587, 0.09, 0.06)
  },
  play: () => {
    tick(0, 3200, 0.03, 0.32)
    note(0, 660, 0.08, 0.06, undefined, 'triangle')
    note(0.06, 990, 0.08, 0.06, undefined, 'triangle')
    note(0.12, 1320, 0.2, 0.07)
    note(0.12, 1980, 0.16, 0.015)
  },
  tab: () => {
    sweep(0, 900, 3400, 0.07, 0.22)
    tick(0.055, 2600, 0.03, 0.3)
  },
  select: () => {
    tick(0, 2600, 0.025, 0.28)
    note(0, 520, 0.07, 0.07, 820)
  }
}

export function playSound(kind: Sound): void {
  if (!enabled) return
  try {
    SOUNDS[kind]()
  } catch {
    // Sin audio disponible: la interfaz sigue igual, en silencio.
  }
}
