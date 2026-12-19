import { getLang, t } from '../../shared/i18n.ts'
import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/m-plus-rounded-1c/500.css'
import '@fontsource/m-plus-rounded-1c/700.css'
import './overlay.css'

/**
 * Botón flotante del modo móvil: queda encima del juego (Eden a pantalla
 * completa) para cerrarlo y volver a Okio sin usar el teclado del PC.
 */
function Overlay() {
  const [busy, setBusy] = useState(false)

  async function stop() {
    if (busy) return
    setBusy(true)
    try {
      await window.api.stopGame()
    } finally {
      setBusy(false)
    }
  }

  return (
    <button type="button" onClick={stop} disabled={busy} aria-label={t('Volver a Okio cerrando el juego')}>
      <span className="icon" aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
          <rect x="2" y="2" width="12" height="12" rx="2.5" />
        </svg>
      </span>
      <span className="text">
        <b>{busy ? t('Cerrando…') : t('Volver a Okio')}</b>
        <span>{t('Cerrar el juego')}</span>
      </span>
    </button>
  )
}

document.documentElement.lang = getLang()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Overlay />
  </StrictMode>
)
