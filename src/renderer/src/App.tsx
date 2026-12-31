import { locale, t } from '../../shared/i18n.ts'
import { useEffect, useRef, useState } from 'react'
import type { AddonMeta, CatalogQuery, CloudOffer, EdenStatus, Game, LibraryState, ThemeMode } from '../../shared/types.ts'
import { AddonDetail } from './AddonDetail.tsx'
import { Addons } from './Addons.tsx'
import { Calendar } from './Calendar.tsx'
import { CloudOfferDialog } from './CloudOffer.tsx'
import { EdenTuneDialog } from './EdenTune.tsx'
import type { TuneReason } from '../../shared/eden-tune.ts'
import { chordHold, newChordState, type ChordState } from './chord.ts'
import { GeneratedArt, isRunning, useDownloads, useEden } from './components.tsx'
import { Discover, presetDiscover, type DiscoverTab } from './Discover.tsx'
import { Downloads } from './Downloads.tsx'
import { Home, type Nav } from './Home.tsx'
import { Controllers } from './Controllers.tsx'
import { Library, randomGame } from './Library.tsx'
import { LogoMark } from './Logo.tsx'
import { MobileSettings } from './MobileSettings.tsx'
import { PowerMenu } from './PowerMenu.tsx'
import { Screensaver } from './Screensaver.tsx'
import { defaultPadConfig, PAD_BUTTONS } from '../../shared/pad-config.ts'
import { focusDefault, setPadMap, usePad } from './pad.ts'
import { Search } from './Search.tsx'
import { gameDeleteTarget, useGameDeletion } from './DeleteGame.tsx'
import { Settings } from './Settings.tsx'
import { setSoundsEnabled } from './sounds.ts'
import { TitleDetail } from './TitleDetail.tsx'
import { api, launchMessage, thumb } from './util.ts'

type Page = 'home' | 'library' | 'store' | 'downloads' | 'settings'
type StoreTab = 'discover' | 'search' | 'calendar'
type SettingsTab = 'general' | 'pads' | 'addons' | 'mobile'
type Detail = { kind: 'title'; titleId: string } | { kind: 'addon'; source: string; meta: AddonMeta }

/** Las cuatro secciones de la cabecera; L y R del mando las recorren en este orden. */
const TABS: { id: Page; label: string }[] = [
  { id: 'home', label: t('Inicio') },
  { id: 'library', label: t('Biblioteca') },
  { id: 'store', label: t('Tienda') },
  { id: 'downloads', label: t('Descargas') }
]
const THEME_LABEL: Record<ThemeMode, string> = { system: t('como Windows'), light: t('claro'), dark: t('oscuro') }
const THEME_NEXT: Record<ThemeMode, ThemeMode> = { system: 'light', light: 'dark', dark: 'system' }
const LABEL: Record<Page, string> = { home: t('Inicio'), library: t('Biblioteca'), store: t('Tienda'), downloads: t('Descargas'), settings: t('Ajustes') }

export default function App() {
  const [lib, setLib] = useState<LibraryState | null>(null)
  const [libraryVersion, setLibraryVersion] = useState(0)
  const [page, setPage] = useState<Page>('home')
  const [storeTab, setStoreTab] = useState<StoreTab>('discover')
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general')
  /** Pila de fichas abiertas: "Atrás" vuelve a la anterior. */
  const [stack, setStack] = useState<Detail[]>([])
  const [discoverTab, setDiscoverTab] = useState<DiscoverTab>({ kind: 'switch' })
  const [discoverKey, setDiscoverKey] = useState(0)
  const [status, setStatusState] = useState<{ text: string; sticky: boolean } | null>(null)
  /** Avisos normales: se cierran solos a los 4 s. */
  const setStatus = (text: string | null) => setStatusState(text ? { text, sticky: false } : null)
  const { deleteGame, deleteDialog } = useGameDeletion((text) => setStatus(text))
  const [busy, setBusy] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [theme, setTheme] = useState<ThemeMode>('system')
  /** Okio abierto con --stream desde Moonlight: interfaz táctil y a pantalla completa. */
  const [streamMode, setStreamMode] = useState(false)
  const [stopShortcut, setStopShortcut] = useState(true)
  const [pad, setPad] = useState(defaultPadConfig)
  const [screensaver, setScreensaver] = useState(true)
  const [powerOpen, setPowerOpen] = useState(false)
  /** Partida más nueva de otro PC en la nube, ofrecida antes de abrir un juego. */
  const [cloudOffer, setCloudOffer] = useState<CloudOffer | null>(null)
  useEffect(() => api.onCloudOffer(setCloudOffer), [])
  /** Configuración recomendada de Eden; reason null si se abre desde Ajustes. */
  const [edenTune, setEdenTune] = useState<{ reason: TuneReason | null } | null>(null)
  useEffect(() => api.onEdenTuneOffer((reason) => setEdenTune((now) => now ?? { reason })), [])
  const progress = useDownloads()
  // Aviso de Windows al terminar una descarga, solo si Okio no está delante (si lo está, ya se ve).
  const lastStates = useRef<Record<string, string>>({})
  useEffect(() => {
    for (const p of Object.values(progress)) {
      const before = lastStates.current[p.key]
      if (before && before !== 'done' && p.state === 'done' && !document.hasFocus()) {
        const n = new Notification(t('Descarga terminada'), {
          body: p.homebrewKey ? t('{0} ya está en tu biblioteca, listo para jugar.', p.name) : t('{0} se ha descargado.', p.name),
          silent: false
        })
        n.onclick = () => {
          window.focus()
          go('downloads')
        }
      }
      lastStates.current[p.key] = p.state
    }
  }, [progress])
  const activeDownloads = Object.values(progress).filter(isRunning).length
  const eden = useEden()
  const lastRunning = useRef<EdenStatus['running']>(null)
  /** Menú del clic derecho sobre un juego de la biblioteca. */
  const [menu, setMenu] = useState<{ x: number; y: number; game: Game } | null>(null)
  /** Transición a pantalla completa mientras Eden arranca un juego; held si Okio tapa la carga. */
  const [launching, setLaunching] = useState<{ titleId: string; name: string; held: boolean } | null>(null)
  const gameLoading = !!eden?.running?.loading
  const updateNoticed = useRef(false)

  function applyLibrary(s: LibraryState) {
    setLib(s)
    setLibraryVersion((v) => v + 1)
    hideSplash()
  }

  useEffect(() => {
    api.getLibrary().then(applyLibrary)
    api.getSettings().then((s) => {
      setSoundsEnabled(s.sounds)
      setTheme(s.theme)
    })
    api.isWindowFullscreen().then(setFullscreen)
    // El progreso del catálogo se queda mientras dura ("Descargando…"); el mensaje final se cierra solo.
    const offProgress = api.onTitleDbProgress((text) => setStatusState({ text, sticky: /…$/.test(text) }))
    const offChanged = api.onLibraryChanged(applyLibrary)
    const offFull = api.onWindowFullscreen(setFullscreen)
    return () => {
      offProgress()
      offChanged()
      offFull()
    }
  }, [])

  // Avisos de Eden: versión nueva (una vez por sesión) y resumen al cerrar el juego.
  useEffect(() => {
    if (!eden) return
    if (eden.updateAvailable && !updateNoticed.current) {
      updateNoticed.current = true
      setStatus(t('Hay una versión nueva de Eden ({0}). Actualízala en Ajustes.', eden.latest))
    }
    const prev = lastRunning.current
    if (!prev && eden.running) setLaunching({ titleId: eden.running.titleId, name: eden.running.name, held: eden.running.loading })
    if (prev && !eden.running) {
      const min = Math.round((Date.now() - prev.startedAt) / 60000)
      setStatus(min >= 1 ? t('Has jugado {0} min a {1}', min, prev.name) : t('{0} cerrado', prev.name))
    }
    lastRunning.current = eden.running
  }, [eden])

  // Modo móvil: estado inicial y avisos cuando el PC pasa a modo móvil con Okio ya abierto.
  useEffect(() => {
    api.isStreamMode().then(setStreamMode)
    const off = api.onStreamMode(setStreamMode)
    return off
  }, [])

  useEffect(() => {
    document.body.classList.toggle('stream-mode', streamMode)
  }, [streamMode])

  // El ajuste del atajo se relee al entrar en modo móvil y al moverse por Ajustes.
  useEffect(() => {
    api.getSettings().then((s) => {
      setStopShortcut(s.stopShortcut)
      setPad(s.pad)
      setPadMap(s.pad.map)
      setScreensaver(s.screensaver)
    })
  }, [streamMode, page, settingsTab])

  // El interruptor del salvapantallas en Ajustes avisa al momento.
  useEffect(() => {
    const on = (e: Event) => setScreensaver((e as CustomEvent<{ screensaver: boolean }>).detail.screensaver)
    window.addEventListener('okio:settings', on)
    return () => window.removeEventListener('okio:settings', on)
  }, [])

  // Combo del mando para cerrar el juego cuando Okio tiene el foco. Con Eden delante Chromium no da el
  // mando a la página y lo lee pad-watch.ts en el proceso principal.
  const playing = !!eden?.running
  useEffect(() => {
    if (!playing || !stopShortcut) return
    let chord: ChordState = newChordState()
    const t = setInterval(() => {
      const pads = navigator.getGamepads?.() ?? []
      let back = false
      let start = false
      for (const p of pads) {
        if (!p) continue
        back = back || !!p.buttons[pad.stop[0]]?.pressed
        start = start || !!p.buttons[pad.stop[1]]?.pressed
      }
      const res = chordHold(chord, back, start, performance.now(), pad.stopHoldMs)
      chord = res.state
      if (res.fire) void api.askStopGame('pad')
    }, 100)
    return () => clearInterval(t)
  }, [playing, stopShortcut, pad])

  // Por si la biblioteca no llega nunca (un error al cargar), la pantalla de arranque no se queda para siempre.
  useEffect(() => {
    const t = setTimeout(hideSplash, 20000)
    return () => clearTimeout(t)
  }, [])

  // Si Okio tapa la carga, la transición sigue hasta que el juego ya se ve y luego se funde;
  // si no, dura lo justo para que Eden abra su ventana encima.
  useEffect(() => {
    if (!launching || gameLoading) return
    const t = setTimeout(() => setLaunching(null), launching.held ? 600 : 2600)
    return () => clearTimeout(t)
  }, [launching, gameLoading])

  // Los avisos desaparecen solos, salvo el progreso del catálogo, que espera al siguiente mensaje.
  useEffect(() => {
    if (!status || status.sticky) return
    const t = setTimeout(() => setStatus(null), 4000)
    return () => clearTimeout(t)
  }, [status])

  const back = () => setStack((s) => s.slice(0, -1))

  // Esc o el botón "atrás" del ratón cierran la ficha; Ctrl+K busca; Ctrl+F, el buscador de la página.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') back()
      if (e.key === 'k' && e.ctrlKey) {
        e.preventDefault()
        openSearch()
      }
      // Ctrl+F: el buscador de la página (Biblioteca, Descubrir…) si lo hay; si no, la búsqueda general.
      if (e.key === 'f' && e.ctrlKey) {
        e.preventDefault()
        const field = document.querySelector<HTMLInputElement>('.content input[type="search"], .content input.search, .content input[placeholder^="Buscar"]')
        if (field) {
          field.focus()
          field.select()
        } else openSearch()
      }
    }
    const onMouse = (e: MouseEvent) => e.button === 3 && back()
    window.addEventListener('keydown', onKey)
    window.addEventListener('mouseup', onMouse)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mouseup', onMouse)
    }
  }, [])

  /** Copia juegos a la biblioteca (sin rutas, Okio pregunta cuáles). */
  async function importGames(paths?: string[]) {
    setBusy(true)
    try {
      const msg = await api.importGames(paths)
      setStatus(msg)
    } catch {
      setStatus(t('No se han podido añadir los juegos.'))
    } finally {
      setBusy(false)
    }
  }

  // Soltar ficheros de juego en cualquier parte de la ventana los añade a la biblioteca.
  const [dropping, setDropping] = useState(false)
  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      e.dataTransfer!.dropEffect = 'copy'
      setDropping(true)
    }
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setDropping(false)
    }
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      setDropping(false)
      const paths = api.filePaths([...(e.dataTransfer?.files ?? [])])
      if (paths.length) void importGames(paths)
    }
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [])

  async function run(task: () => Promise<LibraryState>) {
    setBusy(true)
    try {
      applyLibrary(await task())
    } finally {
      setBusy(false)
    }
  }

  function go(p: Page) {
    setPage(p)
    setStack([])
  }

  function openSearch() {
    setStoreTab('search')
    go('store')
  }

  const nav: Nav = {
    openTitle: (titleId) => setStack((s) => [...s, { kind: 'title', titleId }]),
    openAddon: (source, meta) => setStack((s) => [...s, { kind: 'addon', source, meta }]),
    discover: (q: CatalogQuery) => {
      presetDiscover(q)
      setDiscoverTab({ kind: 'switch' })
      setDiscoverKey((k) => k + 1)
      setStoreTab('discover')
      go('store')
    },
    onStatus: setStatus
  }

  const padConnected = usePad({
    onBack: () => {
      if (stack.length) back()
    },
    onTab: (delta) => {
      const i = TABS.findIndex((t) => t.id === page)
      const next = TABS[(Math.max(0, i) + delta + TABS.length) % TABS.length]
      go(next.id)
    },
    // X sobre un juego abre su ficha (las fichas de juego llevan data-title).
    onSecondary: (el) => {
      const id = el?.closest<HTMLElement>('[data-title]')?.dataset.title
      if (id) nav.openTitle(id)
    },
    onSearch: openSearch,
    onRandom: () => {
      const g = randomGame(lib?.games ?? [])
      if (!g) return
      nav.openTitle(g.titleId)
      setStatus(t('Al azar: {0}', g.name))
    }
  })

  const detail = stack[stack.length - 1]
  const prev = stack[stack.length - 2]
  const backLabel = prev ? t('Atrás') : LABEL[page]
  const contentKey = detail
    ? detail.kind === 'title'
      ? `t:${detail.titleId}`
      : `a:${detail.source}#${detail.meta.id}`
    : `${page}:${storeTab}:${settingsTab}:${discoverKey}`

  // Con mando, cada pantalla nueva empieza con el foco en su elemento principal (tras pintarse y cargar algo).
  useEffect(() => {
    const t = setTimeout(focusDefault, 350)
    return () => clearTimeout(t)
  }, [contentKey])

  return (
    <div
      className="shell"
      onContextMenu={(e) => {
        const id = (e.target as Element).closest<HTMLElement>('[data-title]')?.dataset.title
        const game = id ? lib?.games.find((g) => g.titleId === id) : undefined
        if (!game) return
        e.preventDefault()
        setMenu({ x: e.clientX, y: e.clientY, game })
      }}
    >
      <header className="appbar">
        <div className="brand">
          <LogoMark size={36} />
          okio
        </div>
        <nav className="tabs-main" aria-label={t('Secciones')}>
          {padConnected && <span className="shoulder">L</span>}
          {TABS.map((t) => (
            <button
              key={t.id}
              className={`tab-main ${page === t.id && !detail ? 'active' : ''}`}
              aria-current={page === t.id ? 'page' : undefined}
              onClick={() => go(t.id)}
            >
              {t.label}
              {t.id === 'downloads' && activeDownloads > 0 && <b className="tab-count">{activeDownloads}</b>}
            </button>
          ))}
          {padConnected && <span className="shoulder">R</span>}
        </nav>
        <div className="appbar-tools">
          <button className={`round ${page === 'store' && storeTab === 'search' ? 'active' : ''}`} aria-label={t('Buscar')} title={t('Buscar (Ctrl+K)')} onClick={openSearch}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-4-4" />
            </svg>
          </button>
          <button
            className="round"
            aria-label={t('Tema: {0}. Cambiar a {1}', THEME_LABEL[theme], THEME_LABEL[THEME_NEXT[theme]])}
            title={t('Tema: {0} (pulsa para cambiar)', THEME_LABEL[theme])}
            onClick={() => {
              const next = THEME_NEXT[theme]
              setTheme(next)
              api.setTheme(next).then((s) => setTheme(s.theme))
              setStatus(t('Tema: {0}', THEME_LABEL[next]))
            }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              {theme === 'light' && (
                <>
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
                </>
              )}
              {theme === 'dark' && <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />}
              {theme === 'system' && (
                <>
                  <circle cx="12" cy="12" r="8" />
                  <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" />
                </>
              )}
            </svg>
          </button>
          <button className={`round ${page === 'settings' ? 'active' : ''}`} aria-label={t('Ajustes')} title={t('Ajustes')} onClick={() => go('settings')}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
              <circle cx="15" cy="7" r="2.2" />
              <circle cx="9" cy="17" r="2.2" />
            </svg>
          </button>
          <button className="pill" title={t('Pantalla completa (F11)')} onClick={() => api.toggleWindowFullscreen().then(setFullscreen)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              {fullscreen ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
            </svg>
            <span>{fullscreen ? t('Salir de pantalla completa') : t('Pantalla completa')}</span>
          </button>
          <Clock />
          {streamMode && (
            <button className="pill" title={t('Volver a la ventana normal')} onClick={() => api.exitStreamMode()}>
              {t('Salir del modo móvil')}
            </button>
          )}
          <button className={`round ${powerOpen ? 'active' : ''}`} aria-label={t('Energía')} title={t('Energía: suspender, reiniciar o apagar')} onClick={() => setPowerOpen(true)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M12 3v8" />
              <path d="M6.3 6.8a8 8 0 1 0 11.4 0" />
            </svg>
          </button>
          <button className="round close" aria-label={t('Cerrar Okio')} title={t('Cerrar')} onClick={() => api.closeWindow()}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      </header>

      {!detail && page === 'store' && (
        <SubTabs
          value={storeTab}
          onChange={setStoreTab}
          options={[
            ['discover', t('Descubrir')],
            ['search', t('Buscar')],
            ['calendar', t('Calendario')]
          ]}
        />
      )}
      {!detail && page === 'settings' && (
        <SubTabs
          value={settingsTab}
          onChange={setSettingsTab}
          options={[
            ['general', 'General'],
            ['pads', t('Mandos')],
            ['addons', 'Addons'],
            ['mobile', t('Móvil')]
          ]}
        />
      )}

      <main className="content" key={contentKey}>
        {detail?.kind === 'title' ? (
          <TitleDetail
            titleId={detail.titleId}
            game={lib?.games.find((g) => g.titleId === detail.titleId) ?? null}
            edenExe={lib?.edenExe ?? null}
            backLabel={backLabel}
            onBack={back}
            onStatus={setStatus}
            progress={progress}
            onOpenTitle={nav.openTitle}
            onDiscover={nav.discover}
            collections={lib?.collections ?? []}
            playing={!!eden?.running}
            extrasVersion={libraryVersion}
          />
        ) : detail?.kind === 'addon' ? (
          <AddonDetail
            source={detail.source}
            initial={detail.meta}
            edenExe={lib?.edenExe ?? null}
            lib={lib}
            backLabel={backLabel}
            onBack={back}
            onStatus={setStatus}
            progress={progress}
          />
        ) : page === 'home' ? (
          <Home lib={lib} nav={nav} libraryVersion={libraryVersion} streamMode={streamMode} />
        ) : page === 'library' ? (
          <Library
            lib={lib}
            busy={busy}
            run={run}
            onImport={() => void importGames()}
            onOpen={nav.openTitle}
            onStatus={setStatus}
            libraryVersion={libraryVersion}
          />
        ) : page === 'store' ? (
          storeTab === 'search' ? (
            <Search nav={nav} />
          ) : storeTab === 'calendar' ? (
            <Calendar onOpen={nav.openTitle} libraryVersion={libraryVersion} />
          ) : (
            <Discover
              tab={discoverTab}
              setTab={setDiscoverTab}
              libraryVersion={libraryVersion}
              onOpenTitle={nav.openTitle}
              onOpenAddon={nav.openAddon}
            />
          )
        ) : page === 'downloads' ? (
          <Downloads
            progress={progress}
            onStatus={setStatus}
            onExplore={() => {
              setDiscoverTab({ kind: 'addon', source: 'builtin:homebrew', catalogId: 'game' })
              setStoreTab('discover')
              go('store')
            }}
          />
        ) : settingsTab === 'pads' ? (
          <Controllers
            onStatus={setStatus}
            onSettings={(next) => {
              setStopShortcut(next.stopShortcut)
              setPad(next.pad)
              setPadMap(next.pad.map)
            }}
          />
        ) : settingsTab === 'addons' ? (
          <Addons />
        ) : settingsTab === 'mobile' ? (
          <MobileSettings
            eden={eden}
            onStatus={setStatus}
            onSettings={(next) => setStopShortcut(next.stopShortcut)}
          />
        ) : (
          <Settings lib={lib} busy={busy} run={run} eden={eden} onTune={() => setEdenTune({ reason: null })} />
        )}
      </main>

      {padConnected && (
        <footer className="pad-hints">
          <span>
            <b className="pad-key">{PAD_BUTTONS[pad.map.accept]}</b>{t('Aceptar')}
          </span>
          <span>
            <b className="pad-key">{PAD_BUTTONS[pad.map.back]}</b>{t('Atrás')}
          </span>
          <span>
            <b className="pad-key">{PAD_BUTTONS[pad.map.details]}</b>{t('Ficha')}
          </span>
          <span>
            <b className="pad-key">{PAD_BUTTONS[pad.map.search]}</b>{t('Buscar')}
          </span>
          <span>
            <b className="pad-key">R3</b>{t('Desplazar')}
          </span>
          <span>
            <b className="pad-key">{PAD_BUTTONS[pad.map.prev]} {PAD_BUTTONS[pad.map.next]}</b>{t('Sección')}
          </span>
          <span>
            <b className="pad-key">{PAD_BUTTONS[pad.map.random]}</b>{t('Al azar')}
          </span>
        </footer>
      )}

      {eden?.running && <NowPlaying running={eden.running} />}

      {menu && (
        <GameMenu
          {...menu}
          canPlay={!!lib?.edenExe && !!menu.game.baseFile}
          canDelete={(gameDeleteTarget(menu.game).files?.length ?? 0) > 0}
          onClose={() => setMenu(null)}
          onPlay={async () => {
            const res = await api.launch(menu.game.titleId)
            const msg = launchMessage(res, menu.game.meta?.name ?? menu.game.name)
            if (msg) setStatus(msg)
          }}
          onOpen={() => nav.openTitle(menu.game.titleId)}
          onReveal={() => api.revealGame(menu.game.titleId)}
          onDelete={() => deleteGame(gameDeleteTarget(menu.game))}
        />
      )}

      {powerOpen && <PowerMenu playing={eden?.running?.name ?? null} onClose={() => setPowerOpen(false)} onError={setStatus} />}
      {cloudOffer && <CloudOfferDialog key={`${cloudOffer.titleId}/${cloudOffer.backupId}`} offer={cloudOffer} onStatus={setStatus} onClose={() => setCloudOffer(null)} />}
      {edenTune && !eden?.running && !launching && !streamMode && !cloudOffer && !powerOpen && (
        <EdenTuneDialog reason={edenTune.reason} onStatus={setStatus} onClose={() => setEdenTune(null)} />
      )}
      {deleteDialog}

      <Screensaver games={lib?.games ?? []} enabled={screensaver} blocked={!!eden?.running || !!launching || streamMode || powerOpen || !!cloudOffer || !!edenTune} />

      {launching && (
        <LaunchOverlay {...launching} loading={gameLoading} game={lib?.games.find((g) => g.titleId === launching.titleId)} />
      )}

      {dropping && (
        <div className="drop-hint" aria-hidden="true">
          <div>
            <b>{t('Suelta para añadir los juegos')}</b>
            <span>{t('Se copian a la carpeta de Okio; los originales no se tocan.')}</span>
          </div>
        </div>
      )}

      {status && (
        <div className="toast" role="status">
          {status.text}
        </div>
      )}
    </div>
  )
}

function SubTabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="subtabs" role="tablist">
      {options.map(([id, label]) => (
        <button key={id} role="tab" aria-selected={value === id} className={`chip ${value === id ? 'active' : ''}`} onClick={() => onChange(id)}>
          {label}
        </button>
      ))}
    </div>
  )
}

/** Hora del sistema, como en una consola. */
function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000)
    return () => clearInterval(t)
  }, [])
  return <div className="clock">{now.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}</div>
}

/** Barra fija con el juego que está abierto en Eden. */
function NowPlaying({ running }: { running: NonNullable<EdenStatus['running']> }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000)
    return () => clearInterval(t)
  }, [])
  const min = Math.floor((Date.now() - running.startedAt) / 60000)
  return (
    <div className="now-playing" role="status">
      <span className="now-dot" />
      <span>
        {t('Jugando a')} <b>{running.name}</b>
      </span>
      <span className="muted">{min < 1 ? t('Recién abierto') : `${min} min`}</span>
      <button className="ghost" onClick={() => api.focusEden()}>
        {t('Volver al juego')}
      </button>
    </div>
  )
}

/** Lo que espera la pantalla de carga antes de ofrecer «Mostrar el juego». */
const SLOW_LOAD_MS = 10_000

/**
 * Pantalla de «Abriendo en Eden»: la portada del juego en grande sobre su propio color, difuminado.
 * Con held, tapa la carga del emulador hasta que el juego ya se ve; si tarda, deja mostrarlo ya.
 */
function LaunchOverlay({ name, game, held, loading }: { titleId: string; name: string; held: boolean; loading: boolean; game?: Game }) {
  const art = game?.meta?.iconUrl ?? game?.meta?.bannerUrl
  const back = game?.meta?.bannerUrl ?? art
  const [slow, setSlow] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const showButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!loading) return
    const t = setTimeout(() => setSlow(true), SLOW_LOAD_MS)
    return () => clearTimeout(t)
  }, [loading])
  // Lo que había enfocado debajo no debe recibir el A del mando mientras tanto.
  useEffect(() => {
    ;(document.activeElement as HTMLElement | null)?.blur()
  }, [])
  useEffect(() => {
    if (slow && loading) showButton.current?.focus()
  }, [slow, loading])
  // B o Esc: lo mismo que «Mostrar el juego», pero solo cuando ya se ofrece.
  useEffect(() => {
    const el = ref.current
    if (!el || !held) return
    const reveal = () => {
      if (slow && loading) void api.revealEmulator()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') reveal()
    }
    el.addEventListener('padback', reveal)
    window.addEventListener('keydown', onKey)
    return () => {
      el.removeEventListener('padback', reveal)
      window.removeEventListener('keydown', onKey)
    }
  }, [held, slow, loading])
  const cls = held ? (loading ? 'launch held' : 'launch held leaving') : 'launch'
  return (
    <div ref={ref} className={cls} role="status" aria-live="polite" data-pad-trap={held ? '' : undefined}>
      {back && <img className="launch-bg" src={thumb(back, 480)} alt="" />}
      <div className="launch-card">
        <div className="launch-art">{art ? <img src={thumb(art, 480)} alt="" /> : <GeneratedArt name={name} />}</div>
        <h2>{game?.meta?.name ?? name}</h2>
        <p>
          <span className="launch-dot" />
          {slow && loading ? t('Preparando el juego…') : t('Abriendo en Eden…')}
        </p>
        {slow && loading && (
          <button ref={showButton} className="ghost launch-show" onClick={() => void api.revealEmulator()}>
            {t('Mostrar el juego')}
          </button>
        )}
      </div>
    </div>
  )
}

/** Funde y quita la pantalla de arranque de index.html (la primera vez que llega la biblioteca). */
function hideSplash(): void {
  const splash = document.getElementById('splash')
  if (!splash || splash.classList.contains('gone')) return
  // Un fotograma después, para que Inicio ya esté pintado debajo.
  requestAnimationFrame(() => {
    splash.classList.add('gone')
    setTimeout(() => splash.remove(), 500)
  })
}

/** Menú contextual de un juego: Jugar, Ver ficha y Mostrar en el Explorador. Se cierra al elegir o al pulsar fuera. */
function GameMenu({
  x,
  y,
  game,
  canPlay,
  canDelete,
  onClose,
  onPlay,
  onOpen,
  onReveal,
  onDelete
}: {
  x: number
  y: number
  game: Game
  canPlay: boolean
  canDelete: boolean
  onClose: () => void
  onPlay: () => void
  onOpen: () => void
  onReveal: () => void
  onDelete: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  // Dentro de la ventana aunque el clic esté cerca del borde.
  const left = Math.min(x, window.innerWidth - 240)
  const top = Math.min(y, window.innerHeight - 216)
  // Con una referencia: App se repinta a menudo (reloj, descargas) y el efecto no debe repetirse.
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const onClose = () => closeRef.current()
    ref.current?.querySelector('button')?.focus({ preventScroll: true })
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return
      if (e.type === 'mousedown' && ref.current?.contains(e.target as Node)) return
      if (e instanceof KeyboardEvent) e.stopImmediatePropagation()
      onClose()
    }
    window.addEventListener('mousedown', close, true)
    window.addEventListener('keydown', close, true)
    window.addEventListener('blur', close)
    window.addEventListener('wheel', close, true)
    return () => {
      window.removeEventListener('mousedown', close, true)
      window.removeEventListener('keydown', close, true)
      window.removeEventListener('blur', close)
      window.removeEventListener('wheel', close, true)
    }
  }, [])
  const pick = (fn: () => void) => () => {
    onClose()
    fn()
  }
  return (
    <div className="ctx-menu" ref={ref} role="menu" style={{ left, top }}>
      <div className="ctx-title">{game.meta?.name ?? game.name}</div>
      {canPlay && (
        <button role="menuitem" className="ctx-primary" data-sound="play" onClick={pick(onPlay)}>
          {t('Jugar')}
        </button>
      )}
      <button role="menuitem" onClick={pick(onOpen)}>
        {t('Ver ficha')}
      </button>
      <button role="menuitem" onClick={pick(onReveal)}>
        {t('Mostrar en el Explorador')}
      </button>
      {canDelete && (
        <button role="menuitem" className="ctx-danger" onClick={pick(onDelete)}>
          {t('Eliminar')}
        </button>
      )}
    </div>
  )
}

