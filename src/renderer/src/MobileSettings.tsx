import { t } from '../../shared/i18n.ts'
import { useEffect, useState } from 'react'
import type { AppSettings, EdenStatus, SunshineStatus } from '../../shared/types.ts'
import { holdText, PAD_BUTTONS } from '../../shared/pad-config.ts'
import { api, formatSize } from './util.ts'

/**
 * Ajustes → Móvil: jugar a Okio desde el móvil con Moonlight.
 * Sunshine (PC) sirve el escritorio y en su lista de apps se registra "Okio",
 * que abre este launcher en modo móvil (--stream). Moonlight lanza cada juego.
 */
export function MobileSettings({
  eden,
  onStatus,
  onSettings
}: {
  eden: EdenStatus | null
  onStatus: (s: string) => void
  onSettings: (s: AppSettings) => void
}) {
  const [s, setS] = useState<AppSettings | null>(null)
  const [sun, setSun] = useState<SunshineStatus | null>(null)
  const [checking, setChecking] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [installingVigem, setInstallingVigem] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [starting, setStarting] = useState(false)

  async function refreshSettings() {
    const next = await api.getSettings()
    setS(next)
    onSettings(next)
  }

  useEffect(() => {
    refreshSettings()
    let alive = true
    const refresh = () =>
      api.sunshineStatus().then((st) => {
        if (alive) setSun(st)
      })
    refresh()
    api.sunshineStatus().then((st) => {
      if (!alive) return
      setSun(st)
      if (st.latest == null && !st.checkError) void check()
    })
    const off = api.onSunshineStatus((st) => setSun(st))
    // Sunshine puede arrancarse o cerrarse fuera de Okio: se refresca de vez en cuando.
    const t = setInterval(refresh, 8000)
    window.addEventListener('focus', refresh)
    return () => {
      alive = false
      off()
      clearInterval(t)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  async function check() {
    setChecking(true)
    try {
      setSun(await api.sunshineCheck())
    } finally {
      setChecking(false)
    }
  }

  async function install() {
    setInstalling(true)
    try {
      setSun(await api.sunshineInstall())
      const err = (await api.sunshineStatus()).installError
      if (err) onStatus(`Error: ${err}`)
      else onStatus(t('Instalador de Sunshine lanzado. Termina el asistente en el PC.'))
    } finally {
      setInstalling(false)
    }
  }

  async function installVigem() {
    setInstallingVigem(true)
    try {
      const st = await api.sunshineInstallVigem()
      setSun(st)
      if (st.vigemError) onStatus(`Error: ${st.vigemError}`)
      else onStatus(t('ViGEmBus instalado. Reinicia Sunshine para que lo use.'))
    } finally {
      setInstallingVigem(false)
    }
  }

  async function resync() {
    setSyncing(true)
    try {
      const st = await api.sunshineResync()
      setSun(st)
      onStatus(st.appError ? t('No se pudo registrar: {0}', st.appError) : t('Lanzador «Okio» registrado en Sunshine.'))
    } finally {
      setSyncing(false)
    }
  }

  async function stopGame() {
    setStarting(true)
    try {
      const ok = await api.stopGame()
      onStatus(ok ? t('Cerrando el juego…') : t('No hay ningún juego abierto.'))
    } finally {
      setStarting(false)
    }
  }

  const progress = sun?.downloading
  const pct = progress?.total ? Math.floor((progress.received / progress.total) * 100) : null
  const vigemProgress = sun?.vigemDownloading
  const vigemPct = vigemProgress?.total ? Math.floor((vigemProgress.received / vigemProgress.total) * 100) : null

  return (
    <>
      <header className="topbar">
        <h1>{t('Móvil')}</h1>
      </header>
      <div className="settings">
        <section>
          <h2>{t('Jugar en el móvil')}</h2>
          <p className="muted">
            {t('Con Sunshine en el PC y Moonlight en el móvil puedes jugar desde cualquier habitación. Moonlight te muestra el escritorio y una app llamada «Okio» que abre este lanzador en modo móvil, con botones grandes; desde ahí lanzas los juegos de Eden igual que en el PC.')}
          </p>
        </section>

        <section>
          <h2>Sunshine</h2>
          <div className="setting">
            <div>
              <div className="setting-name">
                Sunshine{' '}
                {sun?.installed ? (
                  <span className="tag">{sun.version ?? t('versión desconocida')}</span>
                ) : sun ? (
                  <span className="tag">{t('No instalado')}</span>
                ) : null}
                {sun?.active && <span className="tag">{t('En marcha')}</span>}
                {sun?.installed && !sun.active && <span className="tag">{t('Detenido')}</span>}
              </div>
              {sun?.installed && sun.exe && (
                <div className="setting-sub path" title={sun.exe}>
                  {sun.exe}
                </div>
              )}
              <div className="setting-sub">
                {progress ? (
                  pct != null ? (
                    t('Descargando el instalador de Sunshine… {0} %', pct)
                  ) : (
                    t('Descargando el instalador de Sunshine… {0}', formatSize(progress.received))
                  )
                ) : installing ? (
                  t('Preparando la descarga…')
                ) : sun?.installError ? (
                  <span className="error">{sun.installError}</span>
                ) : sun?.updateAvailable ? (
                  t('Hay una versión nueva: {0}. Tu configuración y tus apps se conservan.', sun.latest)
                ) : sun?.checkError ? (
                  sun.checkError
                ) : sun?.installed && sun.latest && sun.version ? (
                  t('Tienes la última versión.')
                ) : sun?.latest ? (
                  t('Última versión publicada: {0}.', sun.latest)
                ) : (
                  t('Software libre para transmitir el escritorio del PC. Se instala en el PC con su asistente.')
                )}
              </div>
              {sun?.checkError && sun.latest && <div className="setting-sub muted">{sun.checkError}</div>}
            </div>
            <div className="setting-actions-inline">
              {(!sun?.installed || sun?.updateAvailable) && (
                <button className="ghost" disabled={installing || !!progress} onClick={install}>
                  {!sun?.installed ? t('Instalar Sunshine') : t('Actualizar a {0}', sun.latest)}
                </button>
              )}
              <button className="ghost" disabled={checking || installing || !!progress} onClick={check}>
                {checking ? t('Buscando…') : t('Buscar actualización')}
              </button>
              <button className="ghost" onClick={() => api.sunshinePanel()}>
                {t('Abrir panel')}
              </button>
            </div>
          </div>

          <div className="setting">
            <div>
              <div className="setting-name">
                {t('Lanzador «Okio» en Moonlight')}{' '}
                {sun?.appRegistered === true && sun.appCurrent && <span className="tag">{t('Registrado')}</span>}
                {sun?.appRegistered === true && !sun.appCurrent && <span className="tag warn">{t('Desactualizado')}</span>}
                {sun?.appRegistered === false && <span className="tag">{t('Sin registrar')}</span>}
              </div>
              <div className="setting-sub">
                {sun?.appRegistered == null
                  ? t('Se pondrá aquí apps.json en cuanto Sunshine esté instalado o abierto una vez.')
                  : t('Añade la entrada «Okio» a la lista de apps de Sunshine para que aparezca en Moonlight. El resto de tus apps no se tocan.')}
              </div>
              {sun?.configPath && (
                <div className="setting-sub path" title={sun.configPath}>
                  {sun.configPath}
                </div>
              )}
              {sun?.restartHint && (
                <div className="setting-sub warn">
                  {t('Reinicia Sunshine (ciérralo y vuelve a abrirlo) para que Moonlight vea el lanzador «Okio».')}
                </div>
              )}
              {sun?.appError && <div className="setting-sub error">{sun.appError}</div>}
            </div>
            <div className="setting-actions-inline">
              <button className="ghost" disabled={syncing || !sun?.configPath} onClick={resync}>
                {syncing ? t('Registrando…') : sun?.appCurrent ? t('Actualizar entrada') : t('Registrar Okio')}
              </button>
            </div>
          </div>

          <div className="setting">
            <div>
              <div className="setting-name">
                {t('Mando virtual (ViGEmBus)')}{' '}
                {sun?.vigem === true && <span className="tag">{t('Instalado')}</span>}
                {sun?.vigem === false && <span className="tag warn">{t('Falta')}</span>}
              </div>
              <div className="setting-sub">
                {sun?.vigem === false
                  ? t('Moonlight envía los mandos, incluidos los controles en pantalla del móvil, a un gamepad virtual del PC. Sin ViGEmBus, Sunshine los descarta y ni Okio ni Eden los detectan; Okio lo instala solo si falta.')
                  : t('Driver del PC que crea el gamepad virtual donde Moonlight envía los controles del móvil. Si falta, Okio lo instala automáticamente al instalar Sunshine o al abrirse.')}
              </div>
              {vigemProgress ? (
                <div className="setting-sub">
                  {vigemPct != null
                    ? t('Descargando el instalador de ViGEmBus… {0} %', vigemPct)
                    : t('Descargando el instalador de ViGEmBus… {0}', formatSize(vigemProgress.received))}
                </div>
              ) : sun?.vigemInstalling ? (
                <div className="setting-sub">{t('Instalando ViGEmBus… acepta el aviso de permisos de Windows.')}</div>
              ) : null}
              {sun?.vigemError && <div className="setting-sub error">{sun.vigemError}</div>}
              {sun?.vigem === true && (
                <div className="setting-sub muted">{t('Si acabas de instalarlo, reinicia Sunshine para que lo use.')}</div>
              )}
            </div>
            {sun?.vigem === false && (
              <div className="setting-actions-inline">
                <button
                  className="ghost"
                  disabled={installingVigem || sun.vigemInstalling || !!vigemProgress}
                  onClick={installVigem}
                >
                  {sun.vigemInstalling ? t('Instalando…') : installingVigem && !vigemProgress ? t('Preparando…') : t('Instalar ViGEmBus')}
                </button>
              </div>
            )}
          </div>

          <label className="setting toggle">
            <div>
              <div className="setting-name">{t('Mantener el lanzador «Okio» en Sunshine')}</div>
              <div className="setting-sub">
                {t('Al abrir Okio se revisa que la entrada exista y apunte a esta instalación. Se guarda una copia de seguridad en apps.json.okio.bak.')}
              </div>
            </div>
            <input
              type="checkbox"
              checked={s?.streamingApp ?? true}
              onChange={async (e) => {
                const next = await api.setStreamingApp(e.target.checked)
                setS(next)
                onSettings(next)
                setSun(await api.sunshineStatus())
              }}
            />
          </label>

          <label className="setting toggle">
            <div>
              <div className="setting-name">{t('Cerrar el juego desde el mando')}</div>
              <div className="setting-sub">
                {t('Mantén')} {s ? `${PAD_BUTTONS[s.pad.stop[0]]} + ${PAD_BUTTONS[s.pad.stop[1]]} (${holdText(s.pad.stopHoldMs)})` : t('el combo')} {t('en el mando (se cambia en Mandos), o pulsa Ctrl+Alt+Q. En modo móvil también está el botón flotante «Volver a Okio» sobre el juego.')}
              </div>
            </div>
            <input
              type="checkbox"
              checked={s?.stopShortcut ?? true}
              onChange={async (e) => {
                const next = await api.setStopShortcut(e.target.checked)
                setS(next)
                onSettings(next)
              }}
            />
          </label>
        </section>

        <section>
          <h2>{t('Emparejar el móvil')}</h2>
          <ol className="steps">
            <li>
              {t('Instala Sunshine en el PC y abre su panel para crear tu usuario de administración.')}
              {sun && sun.lanIps.length > 0 && (
                <>
                  {' '}
                  {t('Dirección de este PC en la red local:')}{' '}
                  {sun.lanIps.map((ip, i) => (
                    <span key={ip}>
                      {i > 0 && ' o '}
                      <code>{ip}</code>
                    </span>
                  ))}
                  .
                </>
              )}
            </li>
            <li>
              {t('Instala Moonlight en el móvil (Android, iOS o Steam Link) y añade este PC con esa dirección. Si te pide un PIN, acéptalo en el panel de Sunshine.')}
            </li>
            <li>
              {t('Abre la app')} <b>Okio</b> {t('en Moonlight. Para volver al escritorio del PC sin cerrar la sesión, desliza desde arriba o pulsa Atrás en el móvil.')}
            </li>
            <li>
              {t('Dentro de Okio toca la portada de un juego para lanzarlo. Con ViGEmBus instalado puedes jugar con un mando enlazado al móvil o con los controles en pantalla de Moonlight (Ajustes → Controls → Show on-screen controls), además de un mando conectado al PC.')}
            </li>
          </ol>
          <p className="muted">
            {t('Si el móvil está fuera de casa, activa el acceso remoto en el panel de Sunshine (UPnP o reenvío de puertos) o usa una VPN como Tailscale.')}
          </p>
        </section>

        <section>
          <h2>{t('Salir de un juego')}</h2>
          <div className="setting">
            <div>
              <div className="setting-name">{eden?.running ? t('Jugando a {0}', eden.running.name) : t('No hay ningún juego abierto')}</div>
              <div className="setting-sub">
                {t('Cierra Eden y el juego que tenga abierto. En modo móvil también puedes usar el botón flotante de la esquina.')}
              </div>
            </div>
            <button className="ghost" disabled={!eden?.running || starting} onClick={stopGame}>
              {starting ? t('Cerrando…') : t('Cerrar juego')}
            </button>
          </div>
        </section>
      </div>
    </>
  )
}
