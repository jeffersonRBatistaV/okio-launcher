import { getLang, t } from '../../shared/i18n.ts'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/m-plus-rounded-1c/500.css'
import '@fontsource/m-plus-rounded-1c/700.css'
import './hint.css'

const params = new URLSearchParams(location.search)
const a = params.get('a') || 'Back'
const b = params.get('b') || 'Start'
const hold = params.get('hold') || '1,5 s'

/**
 * Aviso que aparece unos segundos abajo, encima de Eden, al abrir un juego: cómo cerrarlo y volver a
 * Okio. No recibe clics ni foco (el ratón y el mando siguen yendo al juego).
 */
function Hint() {
  return (
    <div className="hint" role="status">
      <span className="lead">{t('Volver a Okio')}</span>
      <span className="keys">
        {t('mantén')} <kbd>{a}</kbd> + <kbd>{b}</kbd> {hold}
      </span>
      <span className="or">{t('o')}</span>
      <span className="keys">
        <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>Q</kbd>
      </span>
    </div>
  )
}

document.documentElement.lang = getLang()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Hint />
  </StrictMode>
)
