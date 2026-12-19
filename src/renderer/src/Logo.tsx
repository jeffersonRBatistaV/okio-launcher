/**
 * Marca de Okio. Mientras se elige el diseño definitivo, las opciones viven aquí;
 * LOGO decide cuál se usa en la app.
 *  - 'oio':   las dos oes del nombre con un trazo en medio (también, un mando visto desde arriba).
 *  - 'play':  la O con el triángulo de Jugar dentro.
 *  - 'smile': las dos oes como ojos y una sonrisa (Okio viene de «ocio»).
 *  - 'chaise': alguien tumbado jugando, con las rodillas en alto.
 *  - 'couch':  un sofá con el mando en el asiento.
 *  - 'puf':    alguien hundido en un puf, jugando.
 *  - 'armchair' / 'recliner' / 'beanbag': de perfil, en sillón, sillón reclinable o puf, con el mueble en un tono
 *    más suave y el mando de lado.
 *  - 'seated' / 'player' / 'wide': versión simple, persona sentada con un mando reconocible (en sillón, sin mueble,
 *    o en un sillón ancho).
 */
export type LogoVariant = 'oio' | 'play' | 'smile' | 'chaise' | 'couch' | 'puf' | 'armchair' | 'recliner' | 'beanbag' | 'seated' | 'player' | 'wide'

/** Dibujos fijos (escritos aquí, no vienen de fuera), en el mismo lienzo de 64 × 64. */
const SIDE: Partial<Record<LogoVariant, string>> = {
  "armchair": "<path d=\"M9 22 Q9 18 13 18 H17 Q20 18 20 22 V36 H44 Q48 36 48 40 V46 Q48 49 45 49 H12 Q9 49 9 46 Z M12 49 h4 v4 h-4 z M41 49 h4 v4 h-4 z\" fill=\"currentColor\" opacity=\".45\"/><circle cx=\"26\" cy=\"13\" r=\"6\" fill=\"currentColor\"/><path d=\"M27 21 L29 33 L44 31 L51 42\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M28 25 L37 27\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><rect x=\"35\" y=\"21\" width=\"12\" height=\"6.5\" rx=\"3.2\" fill=\"currentColor\" transform=\"rotate(-35 41 24)\"/>",
  "recliner": "<path d=\"M10 14 Q8 14 9 17 L15 43 Q16 46 19 46 H44 L55 37 Q57 35 55 33 L52 32 L43 38 H22 L16 16 Q15 14 13 14 Z M19 46 h4 v5 h-4 z M40 46 h4 v5 h-4 z\" fill=\"currentColor\" opacity=\".45\"/><circle cx=\"20\" cy=\"14\" r=\"6\" fill=\"currentColor\"/><path d=\"M21 22 L25 35 L40 31 L52 27\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M23 26 L32 28\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><rect x=\"30\" y=\"21\" width=\"12\" height=\"6.5\" rx=\"3.2\" fill=\"currentColor\" transform=\"rotate(-35 36 24)\"/>",
  "beanbag": "<path d=\"M8 48 Q8 36 20 37 Q27 38 30 44 Q36 36 48 37 Q57 38 56 48 Q56 52 50 52 H14 Q8 52 8 48 Z\" fill=\"currentColor\" opacity=\".45\"/><circle cx=\"16\" cy=\"20\" r=\"6\" fill=\"currentColor\"/><path d=\"M18 28 L28 40 L41 30 L53 33\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M20 31 L29 30\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><rect x=\"27\" y=\"23\" width=\"12\" height=\"6.5\" rx=\"3.2\" fill=\"currentColor\" transform=\"rotate(-35 33 26)\"/>",
  "seated": "<path d=\"M11 20 V44 Q11 49 16 49 H42\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"7\" stroke-linecap=\"round\" opacity=\".45\"/><circle cx=\"21\" cy=\"15\" r=\"6\" fill=\"currentColor\"/><path d=\"M22 23 L25 39 H40 L46 50\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><g transform=\"translate(40 26) rotate(-18) scale(.88 .7)\"><path d=\"M-8 -7 H8 Q13 -7 14 -2 L15.5 5 Q16 9 12.5 9 Q10.5 9 9 6.5 L7.5 4 H-7.5 L-9 6.5 Q-10.5 9 -12.5 9 Q-16 9 -15.5 5 L-14 -2 Q-13 -7 -8 -7 Z\" fill=\"currentColor\"/><path d=\"M-8 -2.5 V2.5 M-10.5 0 H-5.5\" stroke=\"var(--accent)\" stroke-width=\"2.2\" stroke-linecap=\"round\"/><circle cx=\"6\" cy=\"-1.5\" r=\"1.6\" fill=\"var(--accent)\"/><circle cx=\"9.5\" cy=\"1.5\" r=\"1.6\" fill=\"var(--accent)\"/></g><path d=\"M24 28 L32 28\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linecap=\"round\"/>",
  "player": "<circle cx=\"19\" cy=\"15\" r=\"6.5\" fill=\"currentColor\"/><path d=\"M20 23 L23 39 H38 L42 50\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"6.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><g transform=\"translate(40 27) rotate(-12) scale(.95 .8)\"><path d=\"M-8 -7 H8 Q13 -7 14 -2 L15.5 5 Q16 9 12.5 9 Q10.5 9 9 6.5 L7.5 4 H-7.5 L-9 6.5 Q-10.5 9 -12.5 9 Q-16 9 -15.5 5 L-14 -2 Q-13 -7 -8 -7 Z\" fill=\"currentColor\"/><path d=\"M-8 -2.5 V2.5 M-10.5 0 H-5.5\" stroke=\"var(--accent)\" stroke-width=\"2.2\" stroke-linecap=\"round\"/><circle cx=\"6\" cy=\"-1.5\" r=\"1.6\" fill=\"var(--accent)\"/><circle cx=\"9.5\" cy=\"1.5\" r=\"1.6\" fill=\"var(--accent)\"/></g><path d=\"M22 30 L29 30\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linecap=\"round\"/>",
  "wide": "<path d=\"M10 24 V46 Q10 50 14 50 H50 Q54 50 54 46 V40\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"6\" stroke-linecap=\"round\" opacity=\".45\"/><circle cx=\"20\" cy=\"18\" r=\"6.5\" fill=\"currentColor\"/><path d=\"M21 26 L24 40 H38 L41 46\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><g transform=\"translate(40 26) rotate(-12) scale(.95 .8)\"><path d=\"M-8 -7 H8 Q13 -7 14 -2 L15.5 5 Q16 9 12.5 9 Q10.5 9 9 6.5 L7.5 4 H-7.5 L-9 6.5 Q-10.5 9 -12.5 9 Q-16 9 -15.5 5 L-14 -2 Q-13 -7 -8 -7 Z\" fill=\"currentColor\"/><path d=\"M-8 -2.5 V2.5 M-10.5 0 H-5.5\" stroke=\"var(--accent)\" stroke-width=\"2.2\" stroke-linecap=\"round\"/><circle cx=\"6\" cy=\"-1.5\" r=\"1.6\" fill=\"var(--accent)\"/><circle cx=\"9.5\" cy=\"1.5\" r=\"1.6\" fill=\"var(--accent)\"/></g><path d=\"M23 31 L30 31\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linecap=\"round\"/>"
}

/** Silueta de mando, centrada en 0,0 (unos 20 × 12). */
function Pad({ transform, fill }: { transform: string; fill: string }) {
  return (
    <path
      transform={transform}
      fill={fill}
      d="M-9 0 Q-9 -5 -4 -5 H4 Q9 -5 9 0 L10 4 Q10.5 7 8 7 Q6 7 5 5 L4 3.5 H-4 L-5 5 Q-6 7 -8 7 Q-10.5 7 -10 4 Z"
    />
  )
}
export const LOGO: LogoVariant = 'armchair'

export function LogoMark({ size = 36, variant = LOGO }: { size?: number; variant?: LogoVariant }) {
  const fg = 'var(--on-accent)'
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="18" fill="var(--accent)" />
      {variant === 'oio' && (
        <g fill="none" stroke={fg} strokeWidth="6" strokeLinecap="round">
          <circle cx="18.5" cy="32" r="8.5" />
          <circle cx="45.5" cy="32" r="8.5" />
          <path d="M32 22 V42" />
        </g>
      )}
      {variant === 'play' && (
        <g>
          <circle cx="32" cy="32" r="17" fill="none" stroke={fg} strokeWidth="6" />
          <path d="M28 24.5 L40 32 L28 39.5 Z" fill={fg} stroke={fg} strokeWidth="3" strokeLinejoin="round" />
        </g>
      )}
      {variant === 'smile' && (
        <g fill="none" stroke={fg} strokeLinecap="round">
          <circle cx="22" cy="27" r="5" strokeWidth="4.5" />
          <circle cx="42" cy="27" r="5" strokeWidth="4.5" />
          <path d="M21 40 Q32 49 43 40" strokeWidth="5" />
        </g>
      )}
      {variant === 'chaise' && (
        <g>
          <path d="M9 22 Q9 44 20 44 H54" fill="none" stroke={fg} strokeWidth="4.5" strokeLinecap="round" />
          <circle cx="18" cy="21" r="5.5" fill={fg} />
          <path d="M21 28 L33 38 L42 27 L52 33" fill="none" stroke={fg} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
          <Pad transform="translate(31.5 22) rotate(-25) scale(.85)" fill={fg} />
          <path d="M24 31 L28 27" stroke={fg} strokeWidth="3.5" strokeLinecap="round" />
        </g>
      )}
      {variant === 'couch' && (
        <g>
          <path d="M15 32 V23 Q15 18 20 18 H44 Q49 18 49 23 V32" fill="none" stroke={fg} strokeWidth="4" />
          <rect x="8" y="30" width="9" height="16" rx="4.5" fill={fg} />
          <rect x="47" y="30" width="9" height="16" rx="4.5" fill={fg} />
          <path d="M17 42 H47" stroke={fg} strokeWidth="5" strokeLinecap="round" />
          <path d="M12 46 V50 M52 46 V50" stroke={fg} strokeWidth="4" strokeLinecap="round" />
          <Pad transform="translate(32 32) scale(1.05)" fill={fg} />
        </g>
      )}
      {variant === 'puf' && (
        <g>
          <path d="M8 48 Q8 36 20 37 Q27 38 30 44 Q36 36 48 37 Q57 38 56 48 Q56 52 50 52 H14 Q8 52 8 48 Z" fill={fg} />
          <circle cx="17" cy="21" r="5.5" fill={fg} />
          <path d="M19 28 L28 38 M33 36 L44 27 L53 31" fill="none" stroke={fg} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
          <Pad transform="translate(31 22) rotate(-20) scale(.85)" fill={fg} />
        </g>
      )}
      {SIDE[variant] && <g style={{ color: fg }} dangerouslySetInnerHTML={{ __html: SIDE[variant]! }} />}
    </svg>
  )
}
