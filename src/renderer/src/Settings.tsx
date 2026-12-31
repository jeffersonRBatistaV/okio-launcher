import { getLang, LANGS, locale, t, type Lang } from '../../shared/i18n.ts'
import { useEffect, useState } from 'react'
import { LogoMark } from './Logo.tsx'
import { CloudSavesSection } from './CloudSettings.tsx'
import type { AppSettings, AppUpdateStatus, EdenStatus, LibraryState } from '../../shared/types.ts'
import { setSoundsEnabled } from './sounds.ts'
import { api, formatDate, formatSize } from './util.ts'

export function Settings({
  lib,
  busy,
  run,
  eden,
  onTune
}: {
  lib: LibraryState | null
  busy: boolean
  run: (task: () => Promise<LibraryState>) => void
  eden: EdenStatus | null
  /** Abre la vista previa de la configuración recomendada de Eden. */
  onTune: () => void
}) {
  const [checking, setChecking] = useState(false)
  const [checkingApp, setCheckingApp] = useState(false)
  const [appUpdate, setAppUpdate] = useState<AppUpdateStatus | null>(null)
  const [s, setS] = useState<AppSettings | null>(null)
  useEffect(() => {
    api.getSettings().then(setS)
  }, [lib])
  useEffect(() => {
    api.appUpdateStatus().then(setAppUpdate)
    return api.onAppUpdateStatus(setAppUpdate)
  }, [])

  const edenDirs = lib?.gameDirs.filter((d) => !s?.extraDirs.includes(d)) ?? []
  const db = lib?.titledb
  const appVersion = appUpdate?.current ?? s?.appVersion ?? ''
  const appLatest = appUpdate?.latest ? `v${appUpdate.latest.replace(/^v/i, '')}` : null

  return (
    <>
      <header className="topbar">
        <h1>{t('Ajustes')}</h1>
      </header>
      <div className="settings">
        <section>
          <h2>Okio</h2>
          <div className="setting">
            <div>
              <div className="setting-name">Okio {appVersion && <span className="tag">v{appVersion.replace(/^v/i, '')}</span>}</div>
              <div className="setting-sub">
                {appUpdate?.downloading
                  ? t('Descargando Okio{0}… {1}', appLatest ? ` ${appLatest}` : '', appUpdate.downloading.total
                        ? `${Math.floor((appUpdate.downloading.received / appUpdate.downloading.total) * 100)} %`
                        : formatSize(appUpdate.downloading.received))
                  : appUpdate?.installing
                    ? t('Instalando actualización… Okio se reiniciará solo.')
                    : appUpdate?.installError
                      ? <span className="error">{appUpdate.installError}</span>
                      : appUpdate?.checkError
                        ? appUpdate.checkError
                        : appUpdate?.updateAvailable
                          ? t('Hay una versión nueva: {0}.', appLatest)
                          : appUpdate?.latest
                            ? t('Tienes la última versión.')
                            : t('Aún no se ha comprobado.')}
              </div>
            </div>
            <div className="setting-actions-inline">
              {appUpdate?.updateAvailable && (
                <button
                  className="ghost"
                  disabled={!!appUpdate.downloading || appUpdate.installing}
                  onClick={async () => setAppUpdate(await api.appUpdateInstall())}
                >
                  {appUpdate.downloading ? t('Descargando…') : appUpdate.installing ? t('Actualizando…') : t('Actualizar a {0}', appLatest)}
                </button>
              )}
              <button
                className="ghost"
                disabled={checkingApp || !!appUpdate?.downloading || !!appUpdate?.installing}
                onClick={async () => {
                  setCheckingApp(true)
                  try {
                    setAppUpdate(await api.appUpdateCheck())
                  } finally {
                    setCheckingApp(false)
                  }
                }}
              >
                {checkingApp ? t('Buscando…') : t('Buscar actualización')}
              </button>
              {appUpdate?.releaseUrl && (
                <button className="ghost" onClick={() => api.openExternal(appUpdate.releaseUrl!)}>
                  {t('Ver release')}
                </button>
              )}
            </div>
          </div>
        </section>

        <section>
          <h2>{t('Emulador')}</h2>
          <div className="setting">
            <div>
              <div className="setting-name">
                Eden {eden?.version && <span className="tag">{eden.version}</span>}
                {eden?.managed && <span className="tag">{t('Instalado por Okio')}</span>}
              </div>
              <div className="setting-sub path" title={s?.edenExe ?? undefined}>
                <bdi>{s?.edenExe ?? t('No encontrado')}</bdi>
              </div>
              <div className="setting-sub">
                {eden?.installing
                  ? t('Descargando Eden{0}… {1}', eden.latest ? ` ${eden.latest}` : '', eden.installing.total
                        ? `${Math.floor((eden.installing.received / eden.installing.total) * 100)} %`
                        : formatSize(eden.installing.received))
                  : eden?.installError
                    ? <span className="error">{eden.installError}</span>
                    : eden?.checkError
                      ? eden.checkError
                      : eden?.missing
                        ? t('Eden ya no está en esta carpeta. Restaurarlo no toca las partidas, claves ni ajustes que sigan en este PC.')
                      : eden?.updateAvailable
                        ? t('Hay una versión nueva: {0}. Tu configuración y tus partidas se conservan.', eden.latest)
                        : eden?.latest && eden.version
                          ? t('Tienes la última versión.')
                          : eden?.latest
                            ? t('Última versión publicada: {0}.', eden.latest)
                            : null}
              </div>
            </div>
            <div className="setting-actions-inline">
              {(!eden?.exe || eden.updateAvailable || (eden.latest && !eden.version)) && !eden?.portable && (
                <button className="ghost" disabled={!!eden?.installing || !!eden?.running} onClick={() => api.edenInstall()}>
                  {!eden?.exe ? (eden?.missing ? t('Restaurar Eden') : t('Instalar Eden')) : eden.updateAvailable ? t('Actualizar a {0}', eden.latest) : t('Instalar {0}', eden.latest)}
                </button>
              )}
              <button
                className="ghost"
                disabled={checking || !!eden?.installing}
                onClick={async () => {
                  setChecking(true)
                  await api.edenCheck()
                  setChecking(false)
                }}
              >
                {checking ? t('Buscando…') : t('Buscar actualización')}
              </button>
              <button className="ghost" onClick={() => run(api.pickEden)}>
                {t('Cambiar')}
              </button>
            </div>
          </div>
          {eden?.exe && (
            <div className="setting">
              <div>
                <div className="setting-name">{t('Optimizar Eden')}</div>
                <div className="setting-sub">{t('Ajusta Eden a la potencia de tu PC. Verás qué cambia antes de aplicarlo.')}</div>
              </div>
              <div className="setting-actions-inline">
                <button className="ghost" disabled={!!eden.installing || !!eden.running} onClick={onTune}>
                  {t('Ver recomendación')}
                </button>
              </div>
            </div>
          )}
          <label className="setting toggle">
            <div>
              <div className="setting-name">{t('Abrir en pantalla completa')}</div>
              <div className="setting-sub">{t('Lanza los juegos con el modo pantalla completa de Eden.')}</div>
            </div>
            <input
              type="checkbox"
              checked={s?.fullscreen ?? true}
              onChange={async (e) => setS(await api.setFullscreen(e.target.checked))}
            />
          </label>
        </section>

        <CloudSavesSection s={s} setS={setS} />

        <section>
          <h2>{t('Interfaz')}</h2>
          <div className="setting">
            <div>
              <div className="setting-name">{t('Idioma')}</div>
              <div className="setting-sub">{t('También cambia los nombres y las descripciones del catálogo: la primera vez se descargan (unos 90 MB).')}</div>
            </div>
            <div className="setting-actions-inline">
              <select className="select" aria-label={t('Idioma')} value={s?.language ?? getLang()} onChange={(e) => void api.setLanguage(e.target.value as Lang)}>
                {LANGS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <label className="setting toggle">
            <div>
              <div className="setting-name">{t('Sonidos')}</div>
              <div className="setting-sub">{t('Un clic suave al moverte entre juegos y un sonido corto al pulsar Jugar.')}</div>
            </div>
            <input
              type="checkbox"
              checked={s?.sounds ?? true}
              onChange={async (e) => {
                const next = await api.setSounds(e.target.checked)
                setSoundsEnabled(next.sounds)
                setS(next)
              }}
            />
          </label>
          <label className="setting toggle">
            <div>
              <div className="setting-name">{t('Salvapantallas')}</div>
              <div className="setting-sub">{t('Tras 3 minutos sin tocar nada, pasan imágenes de tus juegos. Cualquier botón vuelve.')}</div>
            </div>
            <input
              type="checkbox"
              checked={s?.screensaver ?? true}
              onChange={async (e) => {
                const next = await api.setScreensaver(e.target.checked)
                setS(next)
                window.dispatchEvent(new CustomEvent('okio:settings', { detail: next }))
              }}
            />
          </label>
          <label className="setting toggle">
            <div>
              <div className="setting-name">{t('Copiar la partida al cerrar cada juego')}</div>
              <div className="setting-sub">{t('Okio guarda las 10 últimas copias de cada juego; se restauran desde su ficha.')}</div>
            </div>
            <input type="checkbox" checked={s?.autoBackup ?? true} onChange={async (e) => setS(await api.setAutoBackup(e.target.checked))} />
          </label>
          <label className="setting toggle">
            <div>
              <div className="setting-name">{t('Abrir Okio al iniciar sesión')}</div>
              <div className="setting-sub">{t('Se abre en una ventana normal cada vez que entras en Windows.')}</div>
            </div>
            <input
              type="checkbox"
              checked={s?.openAtLogin ?? true}
              onChange={async (e) => setS(await api.setOpenAtLogin(e.target.checked))}
            />
          </label>
        </section>

        <section>
          <h2>{t('Recomendaciones')}</h2>
          <label className="setting toggle">
            <div>
              <div className="setting-name">{t('Ocultar contenido sexual en Inicio')}</div>
              <div className="setting-sub">
                {t('Quita de Novedades, Ofertas y "Porque juegas a…" los juegos con desnudez o temas sexuales. En Descubrir y Buscar se siguen viendo.')}
              </div>
            </div>
            <input
              type="checkbox"
              checked={s?.hideAdult ?? true}
              onChange={async (e) => setS(await api.setHideAdult(e.target.checked))}
            />
          </label>
        </section>

        <section>
          <h2>{t('Carpetas de juegos')}</h2>
          <p className="muted">
            {t('Okio lee las carpetas que tienes en Eden. Puedes añadir otras solo para Okio; en ellas se buscan juegos también en las subcarpetas.')}
          </p>
          {edenDirs.map((d) => (
            <div className="setting" key={d}>
              <div className="setting-sub path">{d}</div>
              <span className="tag">{t('Desde Eden')}</span>
            </div>
          ))}
          {s?.extraDirs.map((d) => (
            <div className="setting" key={d}>
              <div className="setting-sub path">{d}</div>
              <button className="ghost" onClick={async () => setS(await api.removeDir(d))}>
                {t('Quitar')}
              </button>
            </div>
          ))}
          <div className="setting-actions">
            <button className="ghost" onClick={async () => setS(await api.addDir())}>
              {t('+ Añadir carpeta')}
            </button>
            <button className="ghost" disabled={busy} onClick={() => run(api.rescan)}>
              {t('Reescanear ahora')}
            </button>
          </div>
        </section>

        <section>
          <h2>{t('Descargas')}</h2>
          <div className="setting">
            <div>
              <div className="setting-name">{t('Carpeta de descargas de addons')}</div>
              <div className="setting-sub path">{s?.downloadsDir}</div>
            </div>
            <button className="ghost" onClick={() => api.openFolder('downloads')}>
              {t('Abrir')}
            </button>
          </div>
        </section>

        <section>
          <h2>{t('Catálogo')}</h2>
          <div className="setting">
            <div>
              <div className="setting-name">{t('titledb (eShop de EE. UU., textos en español)')}</div>
              <div className="setting-sub">
                {db?.state === 'ok'
                  ? t('{0} juegos. Actualizado el {1}; se renueva solo cada 7 días.', db.count.toLocaleString(locale()), formatDate(db.updatedAt?.slice(0, 10)))
                  : db?.state === 'downloading'
                    ? t('Descargando…')
                    : db?.error ?? t('Sin descargar')}
              </div>
            </div>
            <button className="ghost" disabled={busy} onClick={() => run(api.updateTitleDb)}>
              {t('Actualizar ahora')}
            </button>
          </div>
          <p className="muted">
            {t('Las notas de la crítica (Metacritic) se consultan al abrir cada juego y se guardan en caché para las siguientes veces.')}
          </p>
        </section>

        <section>
          <h2>{t('Datos de juego')}</h2>
          <p className="muted">
            {t('Las horas jugadas y la fecha de la última partida se leen de Eden (')}<code>play_time</code> {t('y tus partidas guardadas).')}
          </p>
          <div className="setting">
            <div className="setting-name">{t('Ajustes, lista de deseos y caché del catálogo')}</div>
            <button className="ghost" onClick={() => api.openFolder('data')}>
              {t('Abrir carpeta')}
            </button>
          </div>
        </section>

        <section className="about">
          <LogoMark size={64} />
          <div>
            <div className="about-name">Okio {s?.appVersion && <span className="about-version">v{s.appVersion}</span>}</div>
            <p className="muted">
              {t('Tus juegos de Switch, listos para jugar en Eden. Catálogo y textos de titledb, notas de Metacritic, homebrew de fortheusers y precios de la eShop. Okio no incluye juegos, claves ni firmware.')}
            </p>
          </div>
        </section>
      </div>
    </>
  )
}
