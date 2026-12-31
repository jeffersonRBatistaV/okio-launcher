import { DEFAULT_LANG, isLang, setLang, t, type Lang } from '../shared/i18n.ts'
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, Notification, protocol, screen, shell, Tray } from 'electron'
import { restoreBounds, type WindowState } from './windowstate.ts'
import { spawn } from 'node:child_process'
import { existsSync, statSync, writeFileSync } from 'node:fs'
import { cp, mkdir, readdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises'
import { hostname } from 'node:os'
import { basename, dirname, join } from 'node:path'
import type {
  AddonInfo,
  AddonMeta,
  AddonSource,
  AppSettings,
  AppUpdateStatus,
  CatalogQuery,
  Collection,
  GameExtras,
  PlaySession,
  PowerAction,
  DownloadProgress,
  EdenStatus,
  Game,
  HomeRow,
  LibraryState,
  SearchResults,
  SunshineStatus,
  ThemeMode,
  TitleMeta,
  CloudFolder
} from '../shared/types.ts'
import { cloudSavesRoot, detectClouds, hydrate, latestShared, offerOf, pickNewer } from './cloud.ts'
import { acceptsId, HttpAddon, normalizeAddonUrl, sanitizeMeta, sanitizeSource, type AddonClient } from './addons.ts'
import { buildUpdateScript, canSelfUpdate, compareAppVersions, latestAppRelease, prepareAppUpdate, type AppRelease } from './app-update.ts'
import { BestSellers, matchBestsellers, type BestSeller } from './bestsellers.ts'
import { defaultPadConfig, holdText, normalizePadConfig, PAD_BUTTONS, type PadConfig } from '../shared/pad-config.ts'
import { searchMatcher } from '../shared/search.ts'
import { startPadWatch } from './pad-watch.ts'
import { calendarMonth, filterCatalog, genresOf, isAdult, queryCatalog, similarTo, today, toItem, wishlistItems, yearsOf } from './catalog.ts'
import { watchGameReady } from './emu-ready.ts'
import { Critics } from './critics.ts'
import { Downloads, isHomebrewFile } from './downloads.ts'
import {
  compareVersions,
  installRelease,
  isPortable,
  latestRelease,
  removeOldVersions,
  versionFromPath,
  type EdenRelease
} from './eden-update.ts'
import { edenConfigPath, edenDataRoot, findEdenExe, readGameDirs, readLastSaves, readPlayTime, type GameDir } from './eden.ts'
import { relaxEdenInput } from './eden-input.ts'
import { placeEdenWindow, type Rect as EdenRect, type TargetScreen } from './eden-window.ts'
import { HomebrewAddon } from './homebrew.ts'
import { dirToUse, migrateFromZipert, renameFile } from './rename.ts'
import { addonGames, groupGames, scanDirs } from './library.ts'
import { copyWithProgress, GAME_EXTS, planImport } from './import-games.ts'
import { getPrice, getPrices } from './prices.ts'
import { handleThumbs, LOCAL_SCHEME, registerThumbScheme, tintOf } from './thumbs.ts'
import { createCollection, deleteCollection, FAVORITES, normalizeCollections, renameCollection, toggleIn } from './collections.ts'
import { listMods, modsDir, setAddOnDisabled } from './mods.ts'
import { backupSave, deleteBackup, listBackups, restoreBackup, saveDirs, saveState } from './saves.ts'
import { listShots, safeFileName, screenshotDirFromIni } from './screenshots.ts'
import { computeStats, gameStats } from './stats.ts'
import { isGameStatus, markPlaying, normalizeJournal, updateJournal, type GameStatus, type Journal } from '../shared/journal.ts'
import { applyTune, detectGpus, isExeRunning, isKnownFormat, readVulkanDevice, tuneRows, undoTune, writeIni, type TuneUndo } from './eden-tune.ts'
import { edenGpu, gpuTier, recommend, type EdenTunePlan, type Gpu, type TuneReason, type TuneValues } from '../shared/eden-tune.ts'
import { TitleDb } from './titledb.ts'
import { buildOkioApp, isStreamArg, SUNSHINE_PANEL_URL } from './streaming.ts'
import { checkSunshine, installSunshine, installVigem, sunshineStatus, syncOkioApp } from './sunshine.ts'

interface Settings {
  /** Tamaño, posición y si estaba maximizada la ventana al cerrarla. */
  window?: WindowState
  edenExe: string | null
  wishlist: string[]
  /** URLs base de addons HTTP instalados por el usuario. */
  addons: string[]
  /** Abrir los juegos en pantalla completa (-f). */
  fullscreen: boolean
  /** Carpetas de juegos además de las de Eden. */
  extraDirs: string[]
  /** Última vez que se lanzó cada juego desde Okio (ms). */
  lastLaunched: Record<string, number>
  /** Ocultar juegos con contenido sexual en las recomendaciones de Inicio. */
  hideAdult: boolean
  /** Sonidos de la interfaz al moverse y al pulsar. */
  sounds: boolean
  /** Abrir Okio al iniciar sesión en Windows. */
  openAtLogin: boolean
  /** Tema elegido con el botón de la barra superior. */
  theme: ThemeMode
  /** Mantener la entrada "Okio" en la lista de apps de Sunshine (streaming con Moonlight). */
  streamingApp: boolean
  /** Ctrl+Alt+Q y combo Back + Start para cerrar el juego. */
  stopShortcut: boolean
  /** Colecciones propias; la primera es siempre "Favoritos". */
  collections: Collection[]
  /** Nombre y portada puestos a mano, por Title ID (la portada es un fichero de userData/covers). */
  overrides: Record<string, { name?: string; cover?: string }>
  screensaver: boolean
  autoBackup: boolean
  pad: PadConfig
  /** Idioma de la interfaz y del catálogo. */
  language: Lang
  /** Estado (backlog) y nota de cada juego, por Title ID. */
  journal: Journal
  /** Carpeta de la nube (OneDrive, Google Drive u otra) donde van las copias de las partidas. */
  cloudSaves: CloudFolder | null
  /** Gráficas para las que ya se ofreció (o se dio por vista) la configuración recomendada de Eden. */
  seenGpus: string[]
  /** Para deshacer la última configuración recomendada. */
  edenTuneUndo: TuneUndo | null
}

const settingsPath = () => join(app.getPath('userData'), 'settings.json')
let settings: Settings = { edenExe: null, wishlist: [], addons: [], fullscreen: true, extraDirs: [], lastLaunched: {}, hideAdult: true, sounds: true, openAtLogin: true, theme: 'system', streamingApp: true, stopShortcut: true, collections: [], overrides: {}, screensaver: true, autoBackup: true, pad: defaultPadConfig(), language: DEFAULT_LANG, journal: {}, cloudSaves: null, seenGpus: [], edenTuneUndo: null }
let titledb: TitleDb
let bestsellers: BestSellers
let critics: Critics
/** titleId → millones vendidos; se recalcula si cambia el catálogo o la lista. */
let soldCache: { all: TitleMeta[]; list: BestSeller[]; map: Map<string, number> } | null = null
function soldMap(): Map<string, number> {
  const all = titledb.all()
  const list = bestsellers.get()
  if (soldCache?.all !== all || soldCache.list !== list) soldCache = { all, list, map: matchBestsellers(list, all) }
  return soldCache.map
}
let downloads: Downloads
let state: LibraryState
let win: BrowserWindow | null = null
/** Deja cerrar la ventana de verdad (Salir desde la bandeja, cierre de Windows…). */
let allowClose = false
/** Okio se abrió con --stream desde Moonlight: modo móvil a pantalla completa. */
let streamMode = isStreamArg(process.argv)
/** Botón flotante "Volver a Okio" sobre el juego (solo en modo móvil). */
let overlay: BrowserWindow | null = null
/** Icono de la bandeja del sistema (Okio sigue vivo en segundo plano cuando se cierra la ventana). */
let tray: Tray | null = null
/** Rehace el menú de la bandeja (al mostrar u ocultar la ventana o cambiar de idioma). */
let refreshTrayMenu: () => void = () => {}
/** La primera vez que se oculta a la bandeja, se avisa; después no. */
let trayHintShown = false

const builtinAddons: AddonClient[] = [new HomebrewAddon()]
const httpAddons = new Map<string, HttpAddon>()

/** Icono de la app: fuera del asar cuando está instalada, o en resources/ en desarrollo. */
function resourceFile(name: string): string {
  const packaged = process.resourcesPath ? join(process.resourcesPath, name) : ''
  if (app.isPackaged && packaged && existsSync(packaged)) return packaged
  return join(app.getAppPath(), 'resources', name)
}

async function loadSettings(): Promise<void> {
  try {
    settings = { ...settings, ...JSON.parse(await readFile(settingsPath(), 'utf8')) }
  } catch {
    // primera ejecución
  }
  if (!isLang(settings.language)) settings.language = DEFAULT_LANG
  setLang(settings.language)
  settings.collections = normalizeCollections(settings.collections)
  settings.pad = normalizePadConfig(settings.pad)
  if (!settings.overrides || typeof settings.overrides !== 'object') settings.overrides = {}
  settings.journal = normalizeJournal(settings.journal)
  if (!Array.isArray(settings.seenGpus)) settings.seenGpus = []
  if (typeof settings.edenTuneUndo?.path !== 'string' || !settings.edenTuneUndo.values) settings.edenTuneUndo = null
  const c = settings.cloudSaves as Partial<CloudFolder> | null
  settings.cloudSaves =
    c && typeof c.path === 'string' && c.path && ['onedrive', 'gdrive', 'custom'].includes(String(c.provider))
      ? { provider: c.provider!, label: String(c.label ?? c.provider), path: c.path }
      : null
  for (const url of settings.addons) {
    try {
      const a = new HttpAddon(url)
      httpAddons.set(a.source, a)
    } catch {
      // URL inválida guardada: se ignora
    }
  }
  applyTheme()
}

/**
 * themeSource cambia a la vez prefers-color-scheme en la interfaz y los colores
 * de los botones de la ventana (nativeTheme 'updated' llama a setTitleBarOverlay).
 */
function applyTheme(): void {
  if (!['system', 'light', 'dark'].includes(settings.theme)) settings.theme = 'system'
  nativeTheme.themeSource = settings.theme
  win?.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#1E1F24' : '#ECEDF0')
}

async function saveSettings(): Promise<void> {
  await writeFile(settingsPath(), JSON.stringify(settings, null, 2))
}

function appSettings(): AppSettings {
  return {
    appVersion: app.getVersion(),
    edenExe: settings.edenExe,
    fullscreen: settings.fullscreen,
    extraDirs: settings.extraDirs,
    downloadsDir: downloads.folder,
    hideAdult: settings.hideAdult,
    sounds: settings.sounds,
    openAtLogin: settings.openAtLogin,
    theme: settings.theme,
    streamingApp: settings.streamingApp,
    stopShortcut: settings.stopShortcut,
    screensaver: settings.screensaver,
    autoBackup: settings.autoBackup,
    pad: settings.pad,
    language: settings.language,
    cloudSaves: settings.cloudSaves ? { ...settings.cloudSaves, available: cloudAvailable() } : null,
    deviceName
  }
}

/* ---------- Biblioteca ---------- */

function fileSize(path: string): number | null {
  try {
    return statSync(path).size
  } catch {
    return null
  }
}

async function scan(): Promise<LibraryState> {
  const dirs = await readGameDirs()
  // Las carpetas extra y la de descargas también cuentan como carpetas de juegos.
  const all: GameDir[] = [
    ...dirs,
    ...settings.extraDirs.map((path) => ({ path, deepScan: true })),
    { path: downloads.folder, deepScan: true }
  ]
  const [{ files, unidentified }, playTime, saves] = await Promise.all([scanDirs(all), readPlayTime(), readLastSaves()])
  const homebrew = addonGames(
    downloads.list().filter((i) => isHomebrewFile(i.path)),
    fileSize
  )
  const games = [...groupGames(files, (id) => titledb.get(id)), ...homebrew]
  for (const g of games) {
    g.playSeconds = playTime.get(g.titleId) ?? 0
    const last = Math.max(saves.get(g.titleId) ?? 0, settings.lastLaunched[g.titleId] ?? 0)
    g.lastPlayed = last || null
    originals.set(g.titleId, { name: g.name, meta: g.meta })
    applyOverride(g)
  }
  games.sort((a, b) => a.name.localeCompare(b.name, 'es'))
  state = {
    games,
    edenExe: presentEden(),
    edenMissing: edenMissing(),
    gameDirs: [...dirs.map((d) => d.path), ...settings.extraDirs],
    titledb: titledb.status,
    unidentified,
    collections: settings.collections
  }
  return state
}

/** Nombre y ficha de cada juego antes de aplicar lo puesto a mano (para poder quitarlo). */
const originals = new Map<string, { name: string; meta: TitleMeta | null }>()

/** Nombre y portada puestos a mano: cambian lo que se ve, el resto de la ficha sigue igual. */
function applyOverride(g: Game): void {
  const j = settings.journal[g.titleId]
  if (j?.status) g.status = j.status
  if (j?.note) g.note = j.note
  const o = settings.overrides[g.titleId]
  if (!o || (!o.name && !o.cover)) return
  g.custom = { ...o }
  if (o.name) g.name = o.name
  const cover = o.cover ? `${LOCAL_SCHEME}://cover/${encodeURIComponent(o.cover)}` : null
  const base: TitleMeta = g.meta ?? {
    titleId: g.titleId,
    nsuId: 0,
    name: g.name,
    publisher: null,
    description: null,
    intro: null,
    releaseDate: null,
    genres: [],
    players: null,
    languages: [],
    ageRating: null,
    ratingContent: [],
    iconUrl: null,
    bannerUrl: null,
    screenshots: [],
    size: null
  }
  g.meta = { ...base, name: o.name ?? base.name, iconUrl: cover ?? base.iconUrl }
}

/** Cambios de colecciones o portadas: se guarda, se recalcula la biblioteca y se avisa a la ventana. */
async function libraryEdited(): Promise<LibraryState> {
  await saveSettings()
  // Sin volver a leer el disco: solo cambian nombres, portadas y colecciones.
  if (state) {
    for (const g of state.games) {
      const o = originals.get(g.titleId)
      if (o) {
        g.name = o.name
        g.meta = o.meta
      }
      delete g.custom
      delete g.status
      delete g.note
      applyOverride(g)
    }
    state = { ...state, collections: settings.collections }
  }
  const next = state ?? (await scan())
  win?.webContents.send('library:changed', next)
  return next
}

const isHex = (id: string) => /^[0-9A-F]{16}$/i.test(id)

/* ---------- Partidas, mods y capturas de Eden ---------- */

const localBackupRoot = () => join(app.getPath('userData'), 'saves')
/** Nombre de este PC, que va en cada copia para saber de dónde viene. */
// OKIO_DEVICE lo cambia (para probar con dos «PCs» en el mismo equipo).
const deviceName = (process.env.OKIO_DEVICE || hostname()).slice(0, 64) || 'PC'
/** La carpeta de la nube elegida existe (el cliente de OneDrive o Google Drive está montado). */
function cloudAvailable(): boolean {
  return !!settings.cloudSaves && existsSync(settings.cloudSaves.path)
}
/** Donde van las copias: la nube si está elegida y disponible; si no, este PC. */
function backupRoot(): string {
  return cloudAvailable() ? cloudSavesRoot(settings.cloudSaves!.path) : localBackupRoot()
}
/** Copias de la nube que el usuario ya dijo que no quería usar (en esta sesión). */
const declinedOffers = new Set<string>()
const coversDir = () => join(app.getPath('userData'), 'covers')
const sessionsPath = () => join(app.getPath('userData'), 'sessions.json')

/** El eden.exe configurado, solo si sigue en su sitio. */
function presentEden(): string | null {
  return settings.edenExe && existsSync(settings.edenExe) ? settings.edenExe : null
}

/** Había un Eden configurado, pero se borró o se movió. La ruta se conserva por si vuelve (disco externo). */
function edenMissing(): boolean {
  return !!settings.edenExe && !presentEden()
}

/** Si Eden aparece o desaparece con Okio abierto, la interfaz se entera al volver a la ventana. */
async function refreshEdenPresence(): Promise<void> {
  if (!state || edenInstalling || state.edenExe === presentEden()) return
  win?.webContents.send('library:changed', await scan())
  sendEdenStatus()
}

function edenData(): string | null {
  return edenDataRoot(settings.edenExe)
}

async function edenIni(): Promise<{ path: string; text: string } | null> {
  const root = edenData()
  if (!root) return null
  const path = join(root, 'config', 'qt-config.ini')
  try {
    return { path, text: await readFile(path, 'utf8') }
  } catch {
    return { path, text: '' }
  }
}

/* ---------- Configuración recomendada de Eden ---------- */

let gpuCache: Promise<Gpu[]> | null = null
/** Las gráficas del PC; si la consulta falla, se repite la próxima vez. */
async function pcGpus(): Promise<Gpu[]> {
  gpuCache ??= detectGpus()
  const list = await gpuCache
  if (!list.length) gpuCache = null
  return list
}

type TuneContext = { ini: { path: string; text: string }; gpu: Gpu; target: TuneValues }

/** Todo lo que hace falta para la receta, o por qué no se puede. */
async function tuneContext(): Promise<TuneContext | { error: string }> {
  const exe = settings.edenExe
  if (!exe || !existsSync(exe)) return { error: t('No se encuentra Eden. Elígelo en Ajustes → General.') }
  const ini = await edenIni()
  if (!ini) return { error: t('No encuentro la configuración de Eden') }
  // edenIni da texto vacío también si el fichero existe y no se pudo leer: entonces no se pisa.
  if (!ini.text && (fileSize(ini.path) ?? 0) > 0) return { error: t('No se pudo leer la configuración de Eden') }
  const version = versionFromPath(exe)
  if (!isKnownFormat(ini.text, version)) {
    return { error: ini.text ? t('Okio no conoce la configuración de esta versión de Eden, así que no la toca.') : t('Abre Eden una vez y ciérralo para que cree su configuración. Después vuelve aquí.') }
  }
  const gpu = edenGpu(await pcGpus(), readVulkanDevice(ini.text))
  if (!gpu) return { error: t('No se pudo reconocer la tarjeta gráfica de este PC') }
  const display = win ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay()
  // El lado corto: una pantalla en vertical no necesita más resolución.
  const height = Math.round(Math.min(display.size.width, display.size.height) * display.scaleFactor)
  return { ini, gpu, target: recommend(gpuTier(gpu), height) }
}

async function edenTunePlan(): Promise<EdenTunePlan> {
  const ctx = await tuneContext()
  if ('error' in ctx) return { error: ctx.error, gpu: null, rows: [], canUndo: false }
  return { gpu: ctx.gpu.name, rows: tuneRows(ctx.ini.text, ctx.target), canUndo: settings.edenTuneUndo?.path === ctx.ini.path }
}

/** Eden reescribe su configuración al cerrarse: con él abierto, el cambio se perdería. */
async function edenBusy(): Promise<string | null> {
  if (running) return t('Cierra {0} antes de hacer esto: Eden está abierto.', running.name)
  if (edenInstalling) return t('Eden se está actualizando, espera un momento')
  if (settings.edenExe && (await isExeRunning(settings.edenExe))) return t('Cierra Eden antes de cambiar su configuración.')
  return null
}

async function changeEdenTune(undo: boolean): Promise<{ ok: boolean; error?: string }> {
  try {
    const busy = await edenBusy()
    if (busy) return { ok: false, error: busy }
    if (undo) {
      const ini = await edenIni()
      const saved = settings.edenTuneUndo
      if (!ini?.text || saved?.path !== ini.path) return { ok: false, error: t('No hay nada que deshacer') }
      await writeIni(ini.path, undoTune(ini.text, saved))
      settings.edenTuneUndo = null
      await saveSettings()
      return { ok: true }
    }
    const ctx = await tuneContext()
    if ('error' in ctx) return { ok: false, error: ctx.error }
    const { text, undo: next } = applyTune(ctx.ini.text, ctx.target, ctx.ini.path, settings.edenTuneUndo)
    // Primero lo necesario para deshacer: si falla la escritura, deshacer no encuentra nada que cambiar.
    settings.edenTuneUndo = next
    await saveSettings()
    await writeIni(ctx.ini.path, text)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * Ofrece la configuración recomendada una sola vez al instalar Eden o cuando su gráfica es otra.
 * La primera vez que se ve un PC solo se apunta la gráfica, sin molestar.
 */
async function offerEdenTune(installed: boolean): Promise<void> {
  const ctx = await tuneContext()
  if ('error' in ctx) return
  const seen = settings.seenGpus.includes(ctx.gpu.name)
  const first = settings.seenGpus.length === 0
  if (!seen) {
    settings.seenGpus.push(ctx.gpu.name)
    await saveSettings()
  }
  const reason: TuneReason | null = installed ? 'installed' : !seen && !first ? 'gpu' : null
  if (reason && tuneRows(ctx.ini.text, ctx.target).length) win?.webContents.send('eden:tune:offer', reason)
}

async function shotsDir(): Promise<string | null> {
  const root = edenData()
  if (!root) return null
  return screenshotDirFromIni((await edenIni())?.text ?? '', root)
}

async function gameExtras(titleId: string): Promise<GameExtras> {
  const empty: GameExtras = { hasSave: false, backups: [], mods: [], modsDir: null, shots: [], cloud: null }
  const root = edenData()
  if (!root || !isHex(titleId)) return empty
  const id = titleId.toUpperCase()
  const ini = await edenIni()
  const dir = await shotsDir()
  const [saves, backups, mods, shots] = await Promise.all([
    saveDirs(root, id),
    listBackups(backupRoot(), id),
    listMods(root, ini?.text ?? '', id),
    dir ? listShots(dir, id) : Promise.resolve([])
  ])
  return {
    hasSave: saves.length > 0,
    backups,
    mods,
    modsDir: modsDir(root, id),
    cloud: cloudAvailable() ? settings.cloudSaves!.label : null,
    shots: shots.slice(0, 60).map((s) => ({ ...s, url: `${LOCAL_SCHEME}://shot/${encodeURIComponent(s.file)}` }))
  }
}

/** Apunta una partida lanzada desde Okio (para las estadísticas). */
async function recordSession(session: PlaySession): Promise<void> {
  let list: PlaySession[] = []
  try {
    list = JSON.parse(await readFile(sessionsPath(), 'utf8'))
  } catch {
    // primera sesión
  }
  list.push(session)
  // Unos años de partidas caben de sobra; se guardan las 5000 últimas.
  await writeFile(sessionsPath(), JSON.stringify(list.slice(-5000)))
}

async function readSessions(): Promise<PlaySession[]> {
  try {
    const list = JSON.parse(await readFile(sessionsPath(), 'utf8'))
    return Array.isArray(list) ? list.filter((s) => s && typeof s.titleId === 'string' && s.end > s.start) : []
  } catch {
    return []
  }
}

/** Sirve okio-local://shot/<fichero> (capturas de Eden) y okio-local://cover/<fichero> (portadas propias). */
function handleLocalImages(): void {
  protocol.handle(LOCAL_SCHEME, async (request) => {
    const url = new URL(request.url)
    const name = safeFileName(decodeURIComponent(url.pathname.replace(/^\//, '')))
    const dir = url.hostname === 'shot' ? await shotsDir() : url.hostname === 'cover' ? coversDir() : null
    if (!name || !dir || !/\.(png|jpe?g)$/i.test(name)) return new Response(null, { status: 404 })
    try {
      const buf = await readFile(join(dir, name))
      return new Response(new Uint8Array(buf), {
        headers: { 'content-type': /\.png$/i.test(name) ? 'image/png' : 'image/jpeg', 'cache-control': 'max-age=3600' }
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
}

/** Guarda una imagen como portada propia de un juego (reducida a 1024 px, en JPEG). */
async function saveCover(titleId: string, source: string): Promise<string | null> {
  const img = nativeImage.createFromPath(source)
  if (img.isEmpty()) return null
  const size = img.getSize()
  const out = size.width > 1024 ? img.resize({ width: 1024, quality: 'good' }) : img
  await mkdir(coversDir(), { recursive: true })
  const file = `${titleId.replace(/[^\w-]/g, '_')}-${Date.now()}.jpg`
  await writeFile(join(coversDir(), file), out.toJPEG(88))
  return file
}

/** Ejecuta un programa oculto y devuelve su código de salida (-1 si no arranca). */
function runHidden(cmd: string, args: string[]): Promise<number> {
  return new Promise((resolve) => {
    // Sin detached: un PowerShell lanzado con detached desde Electron sale con 0 sin ejecutar nada.
    const p = spawn(cmd, args, { stdio: 'ignore', windowsHide: true })
    p.on('error', () => resolve(-1))
    p.on('exit', (code) => resolve(code ?? -1))
  })
}

/**
 * Suspender, reiniciar o apagar el PC (la interfaz ya pidió confirmación).
 * Devuelve un mensaje de error si Windows no lo hizo, o null.
 */
async function power(action: PowerAction): Promise<string | null> {
  if (action === 'sleep') {
    // SetSuspendState con Forms suspende de verdad (rundll32 hiberna si la hibernación está activa).
    // Vuelve al despertar el PC; sale con 1 si Windows no quiso suspender.
    const code = await runHidden('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "Add-Type -AssemblyName System.Windows.Forms; if (-not [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)) { exit 1 }"
    ])
    return code === 0 ? null : t('Windows no ha podido suspender el PC.')
  }
  allowClose = true
  const code = await runHidden('shutdown.exe', [action === 'restart' ? '/r' : '/s', '/t', '0'])
  if (code === 0) return null
  allowClose = false
  return action === 'restart'
    ? t('Windows no ha podido reiniciar el PC (código {0}).', code)
    : t('Windows no ha podido apagar el PC (código {0}).', code)
}


let importing = false

/**
 * Copia juegos a la carpeta de descargas de Okio (que se escanea siempre) y reescanea.
 * Sin rutas abre el selector de ficheros. Los originales no se tocan.
 */
async function importGames(paths?: string[]): Promise<string | null> {
  if (importing) return t('Ya se están copiando juegos.')
  if (!paths) {
    const res = await dialog.showOpenDialog(win!, {
      title: t('Añadir juegos'),
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: t('Juegos de Switch'), extensions: GAME_EXTS.map((e) => e.slice(1)) }]
    })
    if (res.canceled || !res.filePaths.length) return null
    paths = res.filePaths
  }
  const dirs = await readGameDirs()
  const scanned = [...dirs, ...settings.extraDirs.map((path) => ({ path, deepScan: true }))]
  const plan = planImport(paths, downloads.folder, scanned, fileSize)
  if (!plan.copy.length) {
    if (plan.already.length) {
      win?.webContents.send('library:changed', await scan())
      return t('Esos juegos ya estaban en tu biblioteca.')
    }
    return t('No hay juegos entre esos archivos (.nsp, .nsz, .xci o .xcz).')
  }
  importing = true
  let done = 0
  const failed: string[] = []
  try {
    await mkdir(downloads.folder, { recursive: true })
    for (const [i, step] of plan.copy.entries()) {
      const name = basename(step.from)
      const count = plan.copy.length > 1 ? t(' ({0} de {1})', i + 1, plan.copy.length) : ''
      progress(t('Copiando {0}{1}…', name, count))
      // Se copia con otro nombre y se renombra al final: un escaneo a medias no ve un juego roto.
      const part = `${step.to}.part`
      try {
        await copyWithProgress(step.from, part, (pct) => progress(t('Copiando {0}{1}: {2} %…', name, count, pct)))
        await rename(part, step.to)
        done++
      } catch {
        failed.push(basename(step.from))
        await unlink(part).catch(() => {})
      }
    }
  } finally {
    importing = false
  }
  win?.webContents.send('library:changed', await scan())
  if (failed.length) return t('No se ha podido copiar: {0}', failed.join(', '))
  return done === 1 ? t('Juego añadido a la biblioteca.') : t('{0} juegos añadidos a la biblioteca.', done)
}

function progress(msg: string): void {
  win?.webContents.send('titledb:progress', msg)
}

async function updateTitleDb(): Promise<LibraryState> {
  await titledb.update(progress)
  return scan()
}

function findGame(titleId: string): Game | undefined {
  return state?.games.find((g) => g.titleId === titleId)
}

/* ---------- Eden: instalación, actualizaciones y partida en curso ---------- */

/** Donde Okio instala Eden: una carpeta por versión. */
const edenBaseDir = () => {
  const local = process.env.LOCALAPPDATA ?? join(app.getPath('home'), 'AppData', 'Local')
  return join(dirToUse(join(local, 'Zipert'), join(local, 'Okio')), 'eden')
}
let edenLatest: EdenRelease | null = null
let edenCheckError: string | undefined
let edenInstalling: { received: number; total: number } | null = null
let edenInstallError: string | undefined
let appLatest: AppRelease | null = null
let appCheckError: string | undefined
let appDownloading: { received: number; total: number } | null = null
let appInstalling = false
let appInstallError: string | undefined
/** Juego abierto; loading mientras Okio tapa la pantalla de carga del emulador. */
let running: { titleId: string; name: string; startedAt: number; pid: number; loading: boolean } | null = null
/** Cómo dejar de esperar a que el juego se vea (lo pone launch). */
let stopReadyWatch: (() => void) | null = null
/** Deshace la pantalla completa que Okio se puso para tapar la carga, si se la puso. */
let coverRestore: (() => void) | null = null

/** Okio deja de tapar al emulador: ni siempre encima ni la pantalla completa prestada. */
function endCover(): void {
  stopReadyWatch?.()
  stopReadyWatch = null
  if (win && !win.isDestroyed()) win.setAlwaysOnTop(false)
  const restore = coverRestore
  coverRestore = null
  restore?.()
}
/** Lo más que Okio tapa al emulador si no llega ninguna señal de que el juego ya se ve. */
const LOADING_MAX_MS = 90_000

function edenStatus(): EdenStatus {
  const exe = presentEden()
  const version = exe ? versionFromPath(exe) : null
  const managed = !!exe && exe.toLowerCase().startsWith(edenBaseDir().toLowerCase())
  return {
    exe,
    missing: edenMissing(),
    version,
    managed,
    portable: !!exe && isPortable(exe),
    latest: edenLatest?.version ?? null,
    // Si no se sabe la versión instalada, no se insiste: se puede actualizar a mano desde Ajustes.
    updateAvailable: !!exe && !!edenLatest && !!version && compareVersions(edenLatest.version, version) > 0,
    checkError: edenCheckError,
    installing: edenInstalling,
    installError: edenInstallError,
    running: running && { titleId: running.titleId, name: running.name, startedAt: running.startedAt, loading: running.loading }
  }
}

function sendEdenStatus(): void {
  win?.webContents.send('eden:status', edenStatus())
  updateOverlay()
  applyStopShortcut()
}

/* ---------- Okio: comprobación e instalación de actualizaciones ---------- */

function appUpdateStatus(): AppUpdateStatus {
  const current = app.getVersion()
  return {
    current,
    latest: appLatest?.version ?? null,
    updateAvailable: !!appLatest && compareAppVersions(appLatest.version, current) > 0,
    releaseUrl: appLatest?.releaseUrl ?? null,
    checkError: appCheckError,
    downloading: appDownloading,
    installing: appInstalling,
    installError: appInstallError
  }
}

function sendAppUpdateStatus(): void {
  win?.webContents.send('app:update', appUpdateStatus())
}

async function checkAppUpdate(): Promise<AppUpdateStatus> {
  try {
    appLatest = await latestAppRelease(process.arch, app.getVersion())
    appCheckError = appLatest ? undefined : t('Aún no hay versiones de Okio publicadas para Windows')
  } catch (err) {
    appCheckError = t('No se pudo consultar: {0}', String(err).replace(/^Error: /, ''))
  }
  sendAppUpdateStatus()
  return appUpdateStatus()
}

function updatesDir(): string {
  const local = process.env.LOCALAPPDATA ?? join(app.getPath('home'), 'AppData', 'Local')
  return join(dirToUse(join(local, 'Zipert'), join(local, 'Okio')), 'updates')
}

async function installAppUpdate(): Promise<AppUpdateStatus> {
  if (appDownloading || appInstalling) return appUpdateStatus()
  if (!canSelfUpdate(process.execPath)) {
    appInstallError = t('Solo se puede actualizar la versión empaquetada de Okio (Okio.exe)')
    sendAppUpdateStatus()
    return appUpdateStatus()
  }
  if (!appLatest) await checkAppUpdate()
  const rel = appLatest
  if (!rel) {
    appInstallError = appCheckError ?? t('No se encontró ninguna actualización')
    sendAppUpdateStatus()
    return appUpdateStatus()
  }
  if (compareAppVersions(rel.version, app.getVersion()) <= 0) {
    appInstallError = t('Ya tienes la última versión')
    sendAppUpdateStatus()
    return appUpdateStatus()
  }
  appInstallError = undefined
  appDownloading = { received: 0, total: 0 }
  sendAppUpdateStatus()
  try {
    const installer = await prepareAppUpdate(rel, updatesDir(), (received, total) => {
      appDownloading = { received, total }
      sendAppUpdateStatus()
    })
    appDownloading = null
    appInstalling = true
    sendAppUpdateStatus()
    const script = join(updatesDir(), `update-${Date.now()}.ps1`)
    await writeFile(
      script,
      buildUpdateScript({
        pid: process.pid,
        installerPath: installer
      })
    )
    // El script tiene que sobrevivir a Okio. Con detached, PowerShell sale sin hacer nada (no tiene
    // consola), y sin detached Node lo mete en un job que lo mata al cerrar Okio. Un nieto lanzado
    // con Start-Process queda fuera de ese job.
    const child = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Start-Process -WindowStyle Hidden -FilePath powershell.exe -ArgumentList '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File','"${script.replace(/'/g, "''")}"'`
      ],
      { stdio: 'ignore', windowsHide: true }
    )
    child.on('error', (err) => {
      appInstalling = false
      appInstallError = t('No se pudo iniciar la actualización: {0}', err.message)
      sendAppUpdateStatus()
    })
    child.unref()
    allowClose = true
    setTimeout(() => app.quit(), 900)
  } catch (err) {
    appDownloading = null
    appInstalling = false
    appInstallError = t('No se pudo preparar la actualización: {0}', String(err).replace(/^Error: /, ''))
    sendAppUpdateStatus()
  }
  return appUpdateStatus()
}

async function checkEden(): Promise<EdenStatus> {
  try {
    edenLatest = await latestRelease()
    edenCheckError = edenLatest ? undefined : t('No hay versión para Windows en la última release')
  } catch (err) {
    edenCheckError = t('No se pudo consultar: {0}', String(err).replace(/^Error: /, ''))
  }
  sendEdenStatus()
  return edenStatus()
}

async function installEden(): Promise<EdenStatus> {
  if (edenInstalling) return edenStatus()
  if (running) {
    edenInstallError = t('Cierra el juego antes de actualizar Eden')
    return edenStatus()
  }
  if (settings.edenExe && isPortable(settings.edenExe)) {
    edenInstallError = t('Tu Eden es portable (tiene carpeta "user"): actualízalo a mano para no perder sus datos')
    return edenStatus()
  }
  edenInstallError = undefined
  // Restaurar: si Eden solo cambió de carpeta, se usa ese en vez de bajar otro.
  const moved = edenMissing() ? await findEdenExe() : null
  if (moved) {
    settings.edenExe = moved
    await saveSettings()
    win?.webContents.send('library:changed', await scan())
    sendEdenStatus()
    progress(t('Eden encontrado en {0}', dirname(moved)))
    return edenStatus()
  }
  if (!presentEden()) progress(t('Descargando Eden…'))
  if (!edenLatest) await checkEden()
  const rel = edenLatest
  if (!rel) {
    edenInstallError = edenCheckError ?? t('No se encontró ninguna versión de Eden')
    sendEdenStatus()
    progress(edenInstallError)
    return edenStatus()
  }
  const firstInstall = !settings.edenExe
  edenInstalling = { received: 0, total: 0 }
  sendEdenStatus()
  try {
    const exe = await installRelease(rel, edenBaseDir(), (received, total) => {
      edenInstalling = { received, total }
      sendEdenStatus()
    })
    settings.edenExe = exe
    await saveSettings()
    await removeOldVersions(edenBaseDir(), rel.version)
    progress(t('Eden {0} instalado', rel.version))
  } catch (err) {
    edenInstallError = t('No se pudo instalar: {0}', String(err).replace(/^Error: /, ''))
    progress(edenInstallError)
  } finally {
    edenInstalling = null
  }
  const next = await scan()
  win?.webContents.send('library:changed', next)
  sendEdenStatus()
  if (firstInstall && !edenInstallError) void offerEdenTune(true).catch(() => {})
  return edenStatus()
}

/** Pone delante la ventana del emulador que está abierto (por PID). */
function focusEden(): void {
  // AppActivate no basta: Windows no deja que una app en segundo plano cambie el primer plano.
  if (running) forceForeground({ pid: running.pid })
}

/**
 * Windows no deja que una app en segundo plano se ponga delante con un simple focus(): se engancha
 * a la cola de entrada de la ventana activa (AttachThreadInput) y, si aun así no basta, se simula
 * una pulsación de Alt, que es lo que Windows exige para ceder el primer plano.
 */
function forceForeground(hwnd: bigint | { pid: number }): void {
  const src = [
    'using System; using System.Runtime.InteropServices;',
    'public static class OkioFg {',
    '  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();',
    '  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr p);',
    '  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();',
    '  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool on);',
    '  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);',
    '  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);',
    '  [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);',
    '  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);',
    '  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);',
    '  public static void Go(long n) {',
    '    IntPtr h = new IntPtr(n);',
    '    if (IsIconic(h)) ShowWindow(h, 9);',
    '    uint me = GetCurrentThreadId();',
    '    uint fg = GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero);',
    '    if (fg != 0 && fg != me) AttachThreadInput(me, fg, true);',
    '    BringWindowToTop(h); SetForegroundWindow(h);',
    '    if (fg != 0 && fg != me) AttachThreadInput(me, fg, false);',
    '    if (GetForegroundWindow() != h) {',
    '      keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);',
    '      SetForegroundWindow(h);',
    '    }',
    '  }',
    '}'
  ].join('\n')
  // Con un pid se busca su ventana principal (la del emulador, que Okio no conoce de antemano).
  const target =
    typeof hwnd === 'bigint'
      ? hwnd.toString()
      : `(Get-Process -Id ${Math.trunc(hwnd.pid)} -ErrorAction SilentlyContinue).MainWindowHandle.ToInt64()`
  const cmd = `Add-Type -TypeDefinition @'\n${src}\n'@\n$h = ${target}\nif ($h) { [OkioFg]::Go($h) }`
  spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { stdio: 'ignore', windowsHide: true }).on(
    'error',
    () => {}
  )
}

/**
 * Al cerrar Eden, Okio vuelve al frente por encima de todo y con el foco del teclado y del mando
 * (sin foco, Chromium no le pasa el mando a la página).
 */
function bringOkioToFront(): void {
  if (!win || win.isDestroyed() || process.env.OKIO_OFFSCREEN === '1') return
  if (win.isMinimized()) win.restore()
  win.show()
  // Un momento "siempre encima" la saca por delante de cualquier otra ventana.
  win.setAlwaysOnTop(true, 'screen-saver')
  win.moveTop()
  win.focus()
  win.webContents.focus()
  try {
    forceForeground(win.getNativeWindowHandle().readBigUInt64LE(0))
  } catch {
    // sin el truco de Windows queda el focus() de Electron
  }
  setTimeout(() => {
    if (!win || win.isDestroyed()) return
    win.setAlwaysOnTop(false)
    win.focus()
    win.webContents.focus()
  }, 1500)
}

/**
 * Mientras el emulador carga, Okio se queda encima de todo con el foco, para tapar la pantalla de
 * carga. Se repite un par de veces porque el emulador se pone delante al abrir su ventana.
 */
function holdOkioInFront(): void {
  if (!win || win.isDestroyed()) return
  // Con Okio en ventana se vería el emulador por los bordes: mientras carga, pantalla completa.
  if (!win.isFullScreen()) {
    win.setFullScreen(true)
    coverRestore = () => {
      if (win && !win.isDestroyed()) win.setFullScreen(false)
    }
  }
  const lift = (): void => {
    if (!win || win.isDestroyed() || !running?.loading) return
    if (win.isMinimized()) win.restore()
    win.setAlwaysOnTop(true, 'screen-saver')
    win.moveTop()
    win.focus()
    try {
      forceForeground(win.getNativeWindowHandle().readBigUInt64LE(0))
    } catch {
      // sin el truco de Windows queda el siempre encima
    }
  }
  lift()
  for (const ms of [1500, 4000]) setTimeout(lift, ms)
}

/** El juego ya se ve (o se pidió verlo): Okio deja de estar encima, el emulador pasa delante y sale el aviso. */
function releaseLaunch(pid: number, display: Electron.Display): void {
  if (!running || running.pid !== pid || !running.loading) return
  running.loading = false
  sendEdenStatus()
  if (win && !win.isDestroyed()) win.setAlwaysOnTop(false)
  // Okio tiene el primer plano y Windows no deja que otro proceso se lo quite sin más:
  // se le pasa al emulador con el mismo truco que usa Okio para volver al frente.
  forceForeground({ pid })
  // La pantalla completa prestada se quita cuando el emulador ya tapa a Okio.
  setTimeout(endCover, 800)
  showLaunchHint(display)
}

/**
 * La pantalla de Okio en píxeles físicos y en el orden de pantallas de Qt (la principal primero),
 * para colocar ahí la ventana de Eden.
 */
function edenTargetScreen(): { target: TargetScreen; screens: EdenRect[] } | null {
  if (!win || win.isDestroyed()) return null
  const primary = screen.getPrimaryDisplay()
  const ordered = [primary, ...screen.getAllDisplays().filter((d) => d.id !== primary.id)]
  const physical = (r: Electron.Rectangle): EdenRect => screen.dipToScreenRect(null, r)
  const current = screen.getDisplayMatching(win.getBounds())
  const index = ordered.findIndex((d) => d.id === current.id)
  if (index < 0) return null
  return {
    target: { index, bounds: physical(current.bounds), work: physical(current.workArea) },
    screens: ordered.map((d) => physical(d.workArea))
  }
}

/**
 * Antes de jugar: si en la nube hay una partida más nueva hecha en otro PC, se ofrece (pending)
 * o, si ya se eligió usarla, se baja y se restaura. Devuelve un error si no se pudo.
 */
async function cloudBeforeLaunch(titleId: string, name: string, choice?: 'use' | 'local'): Promise<{ pending?: boolean; error?: string }> {
  const root = edenData()
  if (choice === 'local' || !root || !isHex(titleId) || !cloudAvailable()) return {}
  const id = titleId.toUpperCase()
  const latest = latestShared(await listBackups(backupRoot(), id))
  const offer = pickNewer(await saveState(root, id), latest, deviceName)
  if (!offer || (declinedOffers.has(`${id}/${offer.id}`) && choice !== 'use')) return {}
  if (choice !== 'use') {
    win?.webContents.send('cloud:offer', offerOf(titleId, name, offer))
    return { pending: true }
  }
  try {
    await hydrate(join(backupRoot(), id, offer.id))
  } catch {
    return { error: t('La copia de la nube aún no está en este PC. Abre OneDrive o Google Drive, espera a que se sincronice e inténtalo de nuevo.') }
  }
  try {
    await restoreBackup(root, backupRoot(), id, offer.id, Date.now(), deviceName)
  } catch (err) {
    return { error: t('No se pudo restaurar: {0}', err instanceof Error ? err.message : String(err)) }
  }
  return {}
}

async function launch(titleId: string, cloud?: 'use' | 'local'): Promise<{ ok: boolean; error?: string; pending?: boolean }> {
  const exe = settings.edenExe
  if (!exe) return { ok: false, error: t('No se ha configurado eden.exe') }
  if (edenInstalling) return { ok: false, error: t('Eden se está actualizando, espera un momento') }
  if (!existsSync(exe)) {
    void refreshEdenPresence()
    return { ok: false, error: t('Eden ya no está en su carpeta. Restáuralo desde Inicio, la Biblioteca o Ajustes.') }
  }
  const game = findGame(titleId)
  if (!game?.baseFile) return { ok: false, error: t('No hay fichero base para este juego') }
  if (running) {
    if (running.titleId === titleId) {
      focusEden()
      return { ok: true }
    }
    return { ok: false, error: t('Eden ya está abierto con {0}. Ciérralo antes de abrir otro juego.', running.name) }
  }
  if (cloud === 'local') {
    const latest = isHex(titleId) && cloudAvailable() ? latestShared(await listBackups(backupRoot(), titleId.toUpperCase())) : null
    if (latest) declinedOffers.add(`${titleId.toUpperCase()}/${latest.id}`)
  }
  const before = await cloudBeforeLaunch(titleId, game.meta?.name ?? game.name, cloud)
  if (before.pending) return { ok: false, pending: true }
  if (before.error) return { ok: false, error: before.error }
  try {
    // En modo móvil el mando llega como Xbox 360 virtual (ViGEmBus); Okio quita el guid fijado
    // en las asignaciones SDL de Eden para que lo reconozca sin tocar la configuración a mano.
    if (streamMode) {
      const cfg = edenConfigPath()
      if (cfg) await relaxEdenInput(cfg)
    }
    // Eden abre (y pasa a pantalla completa) en la pantalla donde está Okio, no en la última que usó.
    const place = edenTargetScreen()
    if (place) await placeEdenWindow(exe, place.target, place.screens)
    const args = [...(settings.fullscreen ? ['-f'] : []), '-g', game.baseFile.path]
    const child = spawn(exe, args, { detached: true, stdio: 'ignore' })
    child.on('error', (err) => {
      running = null
      endCover()
      sendEdenStatus()
      progress(t('No se pudo abrir Eden: {0}', err.message))
    })
    const holding = !!child.pid && process.env.OKIO_OFFSCREEN !== '1'
    if (child.pid) running = { titleId, name: game.meta?.name ?? game.name, startedAt: Date.now(), pid: child.pid, loading: holding }
    sendEdenStatus()
    const display = win ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay()
    const pid = child.pid
    if (holding && pid) {
      // Okio se queda delante (con su pantalla «Abriendo…») hasta que el juego ya se ve:
      // así no asoma la pantalla de carga del emulador. Luego le cede el sitio y sale el aviso.
      holdOkioInFront()
      stopReadyWatch?.()
      const watch = watchGameReady(pid, LOADING_MAX_MS)
      stopReadyWatch = watch.stop
      void watch.done.then((r) => {
        if (r !== 'stopped') releaseLaunch(pid, display)
      })
    } else if (pid) {
      setTimeout(() => {
        if (running && running.pid === pid) showLaunchHint(display)
      }, 2500)
    }
    // Al cerrar Eden se releen las horas jugadas, "Continuar jugando" se actualiza y Okio vuelve al frente.
    const session = { titleId, start: Date.now() }
    child.on('exit', async () => {
      if (running && running.pid === pid && running.loading) endCover()
      running = null
      void recordSession({ ...session, end: Date.now() }).catch(() => {})
      const root = edenData()
      if (settings.autoBackup && root && isHex(titleId))
        void backupSave(root, backupRoot(), titleId, 'auto', Date.now(), deviceName).catch(() => {})
      hint?.destroy()
      closeStopConfirm(false)
      sendEdenStatus()
      bringOkioToFront()
      const next = await scan()
      win?.webContents.send('library:changed', next)
    })
    child.unref()
    const now = Date.now()
    settings.lastLaunched[titleId] = now
    game.lastPlayed = now
    const journal = markPlaying(settings.journal, titleId, now)
    if (journal !== settings.journal) {
      settings.journal = journal
      void libraryEdited()
    } else saveSettings()
    return { ok: true }
  } catch (err) {
    return { ok: false, error: String(err) }
  }
}

/* ---------- Streaming: Sunshine, modo móvil y salir del juego ---------- */

let sunshineAppError: string | undefined

function sunshineEntry() {
  return buildOkioApp({
    exe: process.execPath,
    appPath: app.getAppPath(),
    packaged: app.isPackaged,
    imagePath: resourceFile('icon.png')
  })
}

async function currentSunshineStatus(): Promise<SunshineStatus> {
  return { ...(await sunshineStatus(sunshineEntry().cmd)), appError: sunshineAppError }
}

async function pushSunshineStatus(): Promise<SunshineStatus> {
  const s = await currentSunshineStatus()
  win?.webContents.send('sunshine:status', s)
  return s
}

async function syncStreamingApp(): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await syncOkioApp(sunshineEntry())
    return res.ok ? { ok: true } : { ok: false, error: res.error }
  } catch (err) {
    return { ok: false, error: String(err).replace(/^Error: /, '') }
  }
}

async function checkSunshineAndPush(): Promise<SunshineStatus> {
  await checkSunshine()
  return pushSunshineStatus()
}

async function installSunshineAndPush(): Promise<SunshineStatus> {
  await installSunshine(() => {
    void pushSunshineStatus()
  })
  if (settings.streamingApp) {
    const res = await syncStreamingApp()
    sunshineAppError = res.ok ? undefined : res.error
  }
  return pushSunshineStatus()
}

async function installVigemAndPush(): Promise<SunshineStatus> {
  await installVigem(() => {
    void pushSunshineStatus()
  })
  return pushSunshineStatus()
}

function taskKill(pid: number, force: boolean): Promise<void> {
  return new Promise((resolve) => {
    const p = spawn('taskkill.exe', ['/PID', String(Math.trunc(pid)), '/T', ...(force ? ['/F'] : [])], {
      windowsHide: true,
      stdio: 'ignore'
    })
    p.on('error', () => resolve())
    p.on('close', () => resolve())
  })
}

/** Cierra el juego abierto: primero con cariño, y si a los 3 s sigue vivo, a la fuerza. */
async function stopGame(): Promise<boolean> {
  const cur = running
  if (!cur) return false
  await taskKill(cur.pid, false)
  for (let i = 0; i < 20 && running?.pid === cur.pid; i++) await new Promise((r) => setTimeout(r, 150))
  if (running?.pid === cur.pid) await taskKill(cur.pid, true)
  return true
}

const OVERLAY_WIDTH = 236
const OVERLAY_HEIGHT = 68

/** Muestra u oculta el botón flotante "Volver a Okio" encima del juego. */
function updateOverlay(): void {
  const show = streamMode && !!running && process.env.OKIO_OFFSCREEN !== '1'
  if (show && !overlay && win) {
    overlay = new BrowserWindow({
      width: OVERLAY_WIDTH,
      height: OVERLAY_HEIGHT,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      focusable: false,
      hasShadow: false,
      title: 'Okio',
      show: false,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        sandbox: false,
        nodeIntegration: false
      }
    })
    overlay.setAlwaysOnTop(true, 'screen-saver')
    overlay.setMenu(null)
    overlay.on('closed', () => {
      overlay = null
    })
    if (process.env.ELECTRON_RENDERER_URL) overlay.loadURL(`${process.env.ELECTRON_RENDERER_URL}/overlay.html?lang=${settings.language}`)
    else overlay.loadFile(join(__dirname, '../renderer/overlay.html'), { query: { lang: settings.language } })
  }
  if (overlay && show) {
    const area = screen.getPrimaryDisplay().workArea
    overlay.setBounds({ x: area.x + area.width - OVERLAY_WIDTH - 24, y: area.y + 24, width: OVERLAY_WIDTH, height: OVERLAY_HEIGHT })
    overlay.setAlwaysOnTop(true, 'screen-saver')
    overlay.showInactive()
  }
  if (!show && overlay) {
    overlay.destroy()
    overlay = null
  }
}

/** Lo que dura el aviso de cómo cerrar el juego (igual que su animación en hint.css). */
const HINT_MS = 7000
const HINT_WIDTH = 860
const HINT_HEIGHT = 84
let hint: BrowserWindow | null = null

/**
 * Al abrir un juego, unos segundos abajo en la pantalla de Eden: cómo cerrarlo y volver a Okio.
 * Ventana aparte, siempre encima, sin foco y sin clics, para no quitarle nada al juego.
 */
function showLaunchHint(display: Electron.Display): void {
  if (!settings.stopShortcut || process.env.OKIO_OFFSCREEN === '1') return
  hint?.destroy()
  const b = display.bounds
  const w = new BrowserWindow({
    x: Math.round(b.x + (b.width - HINT_WIDTH) / 2),
    y: Math.round(b.y + b.height - HINT_HEIGHT - 40),
    width: HINT_WIDTH,
    height: HINT_HEIGHT,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    focusable: false,
    hasShadow: false,
    title: 'Okio',
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false }
  })
  hint = w
  w.setIgnoreMouseEvents(true)
  w.setAlwaysOnTop(true, 'screen-saver')
  w.once('ready-to-show', () => {
    if (w.isDestroyed()) return
    w.showInactive()
    // Eden pasa a pantalla completa justo después de abrir: se vuelve a subir la ventana por si la tapa.
    const lift = setInterval(() => {
      if (w.isDestroyed()) return clearInterval(lift)
      w.setAlwaysOnTop(true, 'screen-saver')
      w.moveTop()
    }, 400)
    setTimeout(() => {
      clearInterval(lift)
      if (!w.isDestroyed()) w.destroy()
    }, HINT_MS)
  })
  w.on('closed', () => {
    if (hint === w) hint = null
  })
  const [a, b2] = settings.pad.stop
  const query = { a: PAD_BUTTONS[a], b: PAD_BUTTONS[b2], hold: holdText(settings.pad.stopHoldMs), lang: settings.language }
  if (process.env.ELECTRON_RENDERER_URL) void w.loadURL(`${process.env.ELECTRON_RENDERER_URL}/hint.html?${new URLSearchParams(query)}`)
  else void w.loadFile(join(__dirname, '../renderer/hint.html'), { query })
}

const CONFIRM_WIDTH = 560
const CONFIRM_HEIGHT = 300
let stopConfirm: BrowserWindow | null = null

/**
 * Modal «¿Cerrar el juego?» en el centro de la pantalla de Eden, encima del juego. Se abre con el
 * combo del mando o Ctrl+Alt+Q y se responde con lo mismo (A/B, Enter/Esc) o con el ratón. Toma el
 * foco para recibir el mando y el teclado; al cancelar, el foco vuelve a Eden.
 */
function askStopGame(via: 'pad' | 'keys'): void {
  if (!running) return
  if (stopConfirm && !stopConfirm.isDestroyed()) {
    stopConfirm.focus()
    return
  }
  const d = win ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay()
  const w = new BrowserWindow({
    x: Math.round(d.bounds.x + (d.bounds.width - CONFIRM_WIDTH) / 2),
    y: Math.round(d.bounds.y + (d.bounds.height - CONFIRM_HEIGHT) / 2),
    width: CONFIRM_WIDTH,
    height: CONFIRM_HEIGHT,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    hasShadow: false,
    title: 'Okio',
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: false,
      nodeIntegration: false
    }
  })
  stopConfirm = w
  w.setAlwaysOnTop(true, 'screen-saver')
  w.setMenu(null)
  w.once('ready-to-show', () => {
    if (w.isDestroyed()) return
    w.show()
    w.moveTop()
    w.focus()
    w.webContents.focus()
    try {
      forceForeground(w.getNativeWindowHandle().readBigUInt64LE(0))
    } catch {
      // queda el focus() de Electron
    }
  })
  w.on('closed', () => {
    if (stopConfirm === w) stopConfirm = null
  })
  const query = { via, name: running.name, lang: settings.language }
  if (process.env.ELECTRON_RENDERER_URL)
    void w.loadURL(`${process.env.ELECTRON_RENDERER_URL}/confirm.html?${new URLSearchParams(query)}`)
  else void w.loadFile(join(__dirname, '../renderer/confirm.html'), { query })
}

/** Cierra el modal de cerrar el juego; si se canceló, el juego recupera el foco. */
function closeStopConfirm(backToGame: boolean): void {
  if (!stopConfirm) return
  if (!stopConfirm.isDestroyed()) stopConfirm.destroy()
  stopConfirm = null
  if (backToGame) focusEden()
}

/** Lector del combo del mando con el juego delante, y con qué configuración se arrancó. */
let padWatch: { key: string; stop: () => void } | null = null

function applyPadWatch(): void {
  const { stop, stopHoldMs } = settings.pad
  const key = running && settings.stopShortcut && process.env.OKIO_OFFSCREEN !== '1' ? `${stop.join('+')}:${stopHoldMs}` : ''
  if ((padWatch?.key ?? '') === key) return
  padWatch?.stop()
  padWatch = key ? { key, stop: startPadWatch(stop, stopHoldMs, () => askStopGame('pad')) } : null
}

/** Atajos para cerrar el juego aunque Eden tenga el teclado y el mando (solo mientras hay un juego abierto). */
function applyStopShortcut(): void {
  applyPadWatch()
  globalShortcut.unregister('Control+Alt+Q')
  if (running && settings.stopShortcut) {
    try {
      globalShortcut.register('Control+Alt+Q', () => {
        askStopGame('keys')
      })
    } catch {
      // otro programa tiene el atajo: queda el botón flotante y el combo del mando
    }
  }
}

function setStreamMode(on: boolean): void {
  if (streamMode === on) return
  streamMode = on
  if (win) {
    if (on) win.setFullScreen(true)
    else win.setFullScreen(false)
  }
  win?.webContents.send('stream:mode', streamMode)
  applyStopShortcut()
  updateOverlay()
}

/* ---------- Catálogo: helpers ---------- */

function ownedSet(): Set<string> {
  return new Set(state.games.filter((g) => g.baseFile).map((g) => g.titleId))
}

function wishedSet(): Set<string> {
  return new Set(settings.wishlist)
}

function playedGames(): Game[] {
  return state.games
    .filter((g) => g.lastPlayed || g.playSeconds > 0)
    .sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0) || b.playSeconds - a.playSeconds)
}

/* ---------- Inicio ---------- */

/** Filas que se calculan al momento (sin red). */
/** Catálogo para recomendaciones: sin contenido sexual si así está configurado. */
function recommendable(): TitleMeta[] {
  const all = titledb.all()
  return settings.hideAdult ? all.filter((m) => !isAdult(m)) : all
}

function homeRows(): HomeRow[] {
  const all = recommendable()
  const owned = ownedSet()
  const wished = wishedSet()
  const scores = critics.scores()
  const rows: HomeRow[] = []

  const playing = playedGames().slice(0, 12)
  if (playing.length) rows.push({ id: 'continue', title: t('Continuar jugando'), kind: 'library', games: playing })

  // Favoritos y colecciones propias, con los juegos que tienes (en el orden en que los añadiste).
  for (const c of settings.collections) {
    const games = c.titleIds.map((id) => findGame(id)).filter((g): g is Game => !!g)
    if (games.length)
      rows.push({ id: c.id === FAVORITES ? 'fav' : `col-${c.id}`, title: c.name, kind: 'library', games })
  }

  if (settings.wishlist.length) {
    const items = settings.wishlist
      .map((id) => titledb.get(id))
      .filter((m): m is TitleMeta => !!m)
      .map((m) => toItem(m, owned, wished, undefined, scores))
    if (items.length)
      rows.push({ id: 'wishlist', title: t('Tu lista de deseos'), kind: 'catalog', items, discover: { wishlistOnly: true } })
  }

  // Lo más vendido de Switch (ventas totales según Wikipedia; la eShop no ofrece ranking sin cuenta).
  const sold = soldMap()
  const top = filterCatalog(all, { sort: 'bestsellers' }, owned, wished, sold).slice(0, 24)
  if (top.length >= 4)
    rows.push({
      id: 'bestsellers',
      title: t('Lo más vendido en Switch'),
      subtitle: t('Copias vendidas en todo el mundo, según Wikipedia'),
      kind: 'catalog',
      items: top.map((m) => toItem(m, owned, wished, sold, scores)),
      discover: { sort: 'bestsellers' }
    })

  const fresh = filterCatalog(all, { sort: 'recent' }, owned, wished)
    .filter((m) => m.iconUrl)
    .slice(0, 24)
  rows.push({
    id: 'new',
    title: t('Novedades en la eShop'),
    kind: 'catalog',
    items: fresh.map((m) => toItem(m, owned, wished, undefined, scores)),
    discover: { sort: 'recent' }
  })

  // "Porque juegas a X": a partir de los dos juegos con más horas.
  const byHours = [...state.games].filter((g) => g.meta && g.playSeconds > 0).sort((a, b) => b.playSeconds - a.playSeconds)
  const shown = new Set<string>()
  for (const g of byHours.slice(0, 2)) {
    const similar = similarTo(all, g.meta!, 20, new Set([...owned, ...shown]))
    similar.forEach((m) => shown.add(m.titleId))
    if (similar.length >= 4)
      rows.push({
        id: `because-${g.titleId}`,
        title: t('Porque juegas a {0}', g.name),
        subtitle: t('{0} h jugadas', Math.round(g.playSeconds / 3600)),
        kind: 'catalog',
        items: similar.map((m) => toItem(m, owned, wished, undefined, scores))
      })
  }

  const upcoming = filterCatalog(all, { sort: 'upcoming' }, owned, wished).slice(0, 20)
  if (upcoming.length >= 3)
    rows.push({
      id: 'upcoming',
      title: t('Próximamente'),
      kind: 'catalog',
      items: upcoming.map((m) => toItem(m, owned, wished, undefined, scores)),
      discover: { sort: 'upcoming' }
    })

  const added = state.games
    .filter((g) => g.addedAt)
    .sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0))
    .slice(0, 12)
  if (added.length) rows.push({ id: 'added', title: t('Añadidos recientemente a tu biblioteca'), kind: 'library', games: added })

  return rows
}

/** Filas que dependen de la red: ofertas de la eShop y catálogos de addons. */
async function homeRemoteRows(): Promise<HomeRow[]> {
  const all = recommendable()
  const owned = ownedSet()
  const wished = wishedSet()
  const scores = critics.scores()
  const rows: HomeRow[] = []

  // Ofertas: tu lista de deseos + juegos parecidos a los tuyos + los 600 más recientes con portada.
  const now = today()
  const pool = new Map<string, TitleMeta>()
  const related = new Set<string>()
  for (const id of settings.wishlist) {
    const m = titledb.get(id)
    if (m) pool.set(id, m)
  }
  for (const g of state.games)
    if (g.meta)
      for (const m of similarTo(all, g.meta, 15, owned)) {
        pool.set(m.titleId, m)
        related.add(m.titleId)
      }
  for (const m of filterCatalog(all, { sort: 'recent' }, owned, wished).filter((m) => m.iconUrl && m.releaseDate! <= now).slice(0, 600))
    pool.set(m.titleId, m)
  for (const id of owned) pool.delete(id)
  const prices = await getPrices([...pool.values()].map((m) => m.nsuId))
  const deals = [...pool.values()]
    .map((m) => ({ m, p: prices.get(m.nsuId) }))
    .filter((x) => x.p?.sale && x.p.regular)
    .map((x) => {
      const reg = Number(x.p!.regular!.replace(/[^0-9.]/g, ''))
      const sale = Number(x.p!.sale!.replace(/[^0-9.]/g, ''))
      return { ...x, reg, pct: reg > 0 ? 1 - sale / reg : 0 }
    })
    .filter((x) => x.pct >= 0.2)
    // Relevancia, no solo descuento: tu lista, luego lo parecido a tus juegos, luego juegos de más precio.
    .sort(
      (a, b) =>
        Number(wished.has(b.m.titleId)) - Number(wished.has(a.m.titleId)) ||
        Number(related.has(b.m.titleId)) - Number(related.has(a.m.titleId)) ||
        b.reg - a.reg ||
        b.pct - a.pct
    )
    .slice(0, 30)
  if (deals.length)
    rows.push({
      id: 'deals',
      title: t('Ofertas en la eShop'),
      subtitle: t('Precios actuales de la eShop americana'),
      kind: 'catalog',
      items: deals.map((d) => ({ ...toItem(d.m, owned, wished, undefined, scores), price: d.p }))
    })

  // Una fila por cada catálogo de cada addon, como el Board de Stremio.
  for (const a of allAddons()) {
    try {
      const m = await a.manifest()
      if (!m.resources.includes('catalog')) continue
      for (const c of m.catalogs) {
        const metas = (await a.catalog(c.id)).slice(0, 20)
        if (metas.length)
          rows.push({
            id: `addon-${a.source}-${c.id}`,
            title: c.name,
            subtitle: m.name,
            kind: 'addon',
            addon: { source: a.source, catalogId: c.id, metas }
          })
      }
    } catch {
      // addon caído: se omite su fila
    }
  }
  return rows
}

/* ---------- Búsqueda global ---------- */

async function searchAll(text: string): Promise<SearchResults> {
  if (!text.trim()) return { library: [], catalog: [], addons: [] }
  const matches = searchMatcher(text)
  const library = state.games.filter((g) => matches(`${g.name} ${g.meta?.publisher ?? ''}`))
  const catalog = queryCatalog(titledb.all(), { search: text, sort: 'recent', limit: 40 }, ownedSet(), wishedSet(), new Map(), critics.scores()).items
  const addons: SearchResults['addons'] = []
  for (const a of allAddons()) {
    try {
      const m = await a.manifest()
      if (!m.resources.includes('catalog')) continue
      for (const c of m.catalogs) {
        const metas = (await a.catalog(c.id, text)).slice(0, 20)
        if (metas.length) addons.push({ source: a.source, catalogId: c.id, catalogName: c.name === m.name ? c.name : `${c.name} (${m.name})`, metas })
      }
    } catch {
      // addon caído
    }
  }
  return { library, catalog, addons }
}

/* ---------- Addons ---------- */

function allAddons(): AddonClient[] {
  return [...builtinAddons, ...httpAddons.values()]
}

function addonBySource(source: string): AddonClient {
  const a = allAddons().find((x) => x.source === source)
  if (!a) throw new Error(t('Addon no instalado'))
  return a
}

async function listAddons(): Promise<AddonInfo[]> {
  return Promise.all(
    allAddons().map(async (a) => {
      try {
        return { source: a.source, builtin: a.builtin, manifest: await a.manifest() }
      } catch (err) {
        return { source: a.source, builtin: a.builtin, manifest: null, error: String(err) }
      }
    })
  )
}

async function installAddon(url: string): Promise<AddonInfo[]> {
  const base = normalizeAddonUrl(String(url))
  const addon = new HttpAddon(base)
  await addon.manifest() // falla aquí si el manifest no es válido
  httpAddons.set(addon.source, addon)
  if (!settings.addons.includes(addon.source)) settings.addons.push(addon.source)
  await saveSettings()
  return listAddons()
}

async function removeAddon(source: string): Promise<AddonInfo[]> {
  httpAddons.delete(source)
  settings.addons = settings.addons.filter((s) => s !== source)
  await saveSettings()
  return listAddons()
}

async function addonSources(source: string | null, id: string, type?: string) {
  const origin = source ? addonBySource(source) : null
  const targets = origin
    ? [origin, ...allAddons().filter((a) => a.source !== origin.source)]
    : allAddons()
  const results = await Promise.all(
    targets.map(async (a) => {
      try {
        const m = await a.manifest()
        const isOrigin = origin?.source === a.source
        if (!isOrigin && !acceptsId(m, id, type)) return null
        return { addon: a.source, addonName: m.name, sources: await a.sources(id, type) }
      } catch {
        return null
      }
    })
  )
  return results.filter((r): r is NonNullable<typeof r> => !!r && r.sources.length > 0)
}

/* ---------- Eliminar ---------- */

/**
 * Mueve a la Papelera de Windows ficheros de un juego (se pueden recuperar desde ahí).
 * Las rutas que manda la interfaz se comprueban contra la biblioteca: no se borra nada
 * que no sea un fichero de ese juego.
 */
async function deleteGameFiles(titleId: string, paths?: string[]) {
  const game = state.games.find((g) => g.titleId === titleId)
  const own = game ? [game.baseFile, ...game.updates, ...game.dlc].filter((f): f is NonNullable<typeof f> => !!f) : []
  const allowed = new Map(own.map((f) => [f.path.toLowerCase(), f.path]))
  const targets = (paths ?? own.map((f) => f.path))
    .map((p) => allowed.get(p.toLowerCase()))
    .filter((p): p is string => !!p)
  let removed = 0
  const failed: string[] = []
  for (const p of targets) {
    try {
      await shell.trashItem(p)
      removed++
    } catch {
      failed.push(p)
    }
  }
  await downloads.forget(targets.filter((p) => !failed.includes(p)))
  const library = await scan()
  win?.webContents.send('library:changed', library)
  return { removed, failed, library }
}

/* ---------- IPC ---------- */

/**
 * La ventana se abre antes de terminar de cargar (catálogo, biblioteca…), para que se vea la
 * pantalla de arranque en vez de nada. Hasta entonces, las peticiones de la interfaz esperan.
 */
let markReady: () => void = () => {}
const ready = new Promise<void>((resolve) => (markReady = resolve))

function handle(channel: string, fn: (e: Electron.IpcMainInvokeEvent, ...args: any[]) => unknown): void {
  ipcMain.handle(channel, async (e, ...args) => {
    await ready
    return fn(e, ...args)
  })
}

function registerIpc(): void {
  handle('library:get', () => state)
  handle('library:rescan', () => scan())
  handle('titledb:update', () => updateTitleDb())
  handle('game:launch', (_e, titleId: string, cloud?: unknown) => launch(String(titleId), cloud === 'use' || cloud === 'local' ? cloud : undefined))
  handle('cloud:detect', () => detectClouds(process.env, existsSync))
  handle('settings:cloudSaves', async (_e, target: unknown) => {
    if (target === null) settings.cloudSaves = null
    else if (target === 'pick') {
      const res = await dialog.showOpenDialog(win!, { title: t('Carpeta para las copias de las partidas'), properties: ['openDirectory', 'createDirectory'] })
      const path = res.canceled ? null : res.filePaths[0]
      if (path) settings.cloudSaves = { provider: 'custom', label: t('Otra carpeta'), path }
    } else {
      // Solo una de las nubes detectadas: la ventana no elige rutas a su antojo.
      const want = target as Partial<CloudFolder>
      const found = detectClouds(process.env, existsSync).find((c) => c.path === want?.path)
      if (found) settings.cloudSaves = found
    }
    await saveSettings()
    return appSettings()
  })
  handle('cloud:migrate', async () => {
    if (!cloudAvailable()) return { copied: 0, error: t('La carpeta de la nube no está disponible') }
    const from = localBackupRoot()
    const to = backupRoot()
    let copied = 0
    try {
      for (const id of await readdir(from).catch(() => [] as string[])) {
        if (!isHex(id)) continue
        for (const b of await listBackups(from, id)) {
          const target = join(to, id, b.id)
          if (existsSync(target)) continue
          await cp(join(from, id, b.id), target, { recursive: true })
          copied++
        }
      }
      return { copied }
    } catch (err) {
      return { copied, error: err instanceof Error ? err.message : String(err) }
    }
  })
  handle('game:stop', () => stopGame())
  // «Mostrar el juego» desde la pantalla de carga de Okio: deja de esperar y pone el emulador delante.
  handle('eden:reveal', () => {
    if (!running?.loading) return false
    const d = win ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay()
    releaseLaunch(running.pid, d)
    return true
  })
  handle('game:askStop', (_e, via: unknown) => askStopGame(via === 'keys' ? 'keys' : 'pad'))
  handle('game:cancelStop', () => closeStopConfirm(true))

  // Colecciones
  handle('collections:toggle', (_e, collectionId: string, titleId: string) => {
    settings.collections = toggleIn(settings.collections, String(collectionId), String(titleId))
    return libraryEdited()
  })
  handle('collections:create', (_e, name: string, titleId?: string) => {
    settings.collections = createCollection(settings.collections, String(name ?? ''), titleId ? String(titleId) : null, `c${Date.now().toString(36)}`)
    return libraryEdited()
  })
  handle('collections:rename', (_e, collectionId: string, name: string) => {
    settings.collections = renameCollection(settings.collections, String(collectionId), String(name ?? ''))
    return libraryEdited()
  })
  handle('collections:delete', (_e, collectionId: string) => {
    settings.collections = deleteCollection(settings.collections, String(collectionId))
    return libraryEdited()
  })

  // Partidas, mods y capturas
  const busyGame = () => (running ? t('Cierra {0} antes de hacer esto: Eden está abierto.', running.name) : null)
  handle('extras:get', (_e, titleId: string) => gameExtras(String(titleId)))
  handle('saves:backup', async (_e, titleId: string) => {
    const id = String(titleId)
    const root = edenData()
    try {
      if (!root || !isHex(id)) throw new Error(t('Este juego no tiene partidas de Eden'))
      const b = await backupSave(root, backupRoot(), id, 'manual', Date.now(), deviceName)
      if (!b) throw new Error(t('Este juego aún no tiene partida guardada'))
      return { ok: true, extras: await gameExtras(id) }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err), extras: await gameExtras(id) }
    }
  })
  handle('saves:restore', async (_e, titleId: string, backupId: string) => {
    const id = String(titleId)
    const root = edenData()
    try {
      const busy = busyGame()
      if (busy) throw new Error(busy)
      if (!root || !isHex(id)) throw new Error(t('Este juego no tiene partidas de Eden'))
      if (cloudAvailable()) await hydrate(join(backupRoot(), id.toUpperCase(), String(backupId).replace(/[^\w-]/g, ''))).catch(() => {
        throw new Error(t('La copia de la nube aún no está en este PC. Abre OneDrive o Google Drive, espera a que se sincronice e inténtalo de nuevo.'))
      })
      await restoreBackup(root, backupRoot(), id, String(backupId), Date.now(), deviceName)
      return { ok: true, extras: await gameExtras(id) }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err), extras: await gameExtras(id) }
    }
  })
  handle('saves:delete', async (_e, titleId: string, backupId: string) => {
    if (isHex(String(titleId))) await deleteBackup(backupRoot(), String(titleId), String(backupId)).catch(() => {})
    return gameExtras(String(titleId))
  })
  handle('mods:set', async (_e, titleId: string, name: string, enabled: boolean) => {
    const id = String(titleId)
    try {
      const busy = busyGame()
      if (busy) throw new Error(busy)
      const ini = await edenIni()
      if (!ini || !isHex(id)) throw new Error(t('No encuentro la configuración de Eden'))
      const mods = await gameExtras(id)
      if (!mods.mods.some((m) => m.name === String(name))) throw new Error(t('Ese mod ya no está'))
      await mkdir(join(ini.path, '..'), { recursive: true })
      await writeFile(ini.path, setAddOnDisabled(ini.text, id.toUpperCase(), String(name), !enabled))
      return { ok: true, extras: await gameExtras(id) }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err), extras: await gameExtras(id) }
    }
  })
  handle('extras:openFolder', async (_e, titleId: string, which: string) => {
    const id = String(titleId).toUpperCase()
    const root = edenData()
    if (!root || !isHex(id)) return
    if (which === 'mods') {
      const dir = modsDir(root, id)
      await mkdir(dir, { recursive: true })
      await shell.openPath(dir)
    } else if (which === 'backups') {
      const dir = join(backupRoot(), id)
      await mkdir(dir, { recursive: true })
      await shell.openPath(dir)
    } else if (which === 'shots') {
      const dir = await shotsDir()
      if (dir) await shell.openPath(dir)
    }
  })

  // Nombre y portada a mano
  handle('custom:name', (_e, titleId: string, name: string | null) => {
    const id = String(titleId)
    if (!findGame(id)) return state
    const clean = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 80) : ''
    const o = { ...settings.overrides[id] }
    if (clean) o.name = clean
    else delete o.name
    if (o.name || o.cover) settings.overrides[id] = o
    else delete settings.overrides[id]
    return libraryEdited()
  })
  handle('custom:cover', async (_e, titleId: string, from: string | null) => {
    const id = String(titleId)
    if (!findGame(id)) return state
    const o = { ...settings.overrides[id] }
    const old = o.cover
    if (from === null) delete o.cover
    else {
      let source: string | null = null
      if (from === 'file') {
        const res = await dialog.showOpenDialog(win!, {
          title: t('Elige una portada'),
          properties: ['openFile'],
          filters: [{ name: t('Imágenes'), extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }]
        })
        source = res.canceled ? null : (res.filePaths[0] ?? null)
      } else if (typeof from === 'string' && from.startsWith('shot:')) {
        const name = safeFileName(from.slice(5))
        const dir = await shotsDir()
        if (name && dir) source = join(dir, name)
      }
      if (!source) return state
      const file = await saveCover(id, source)
      if (!file) return state
      o.cover = file
    }
    // La portada anterior ya no la usa nadie.
    const name = old && old !== o.cover ? safeFileName(old) : null
    if (name) void rm(join(coversDir(), name), { force: true }).catch(() => {})
    if (o.name || o.cover) settings.overrides[id] = o
    else delete settings.overrides[id]
    return libraryEdited()
  })

  handle('stats:get', async () => computeStats(await readSessions()))
  handle('stats:game', async (_e, titleId: string) => gameStats(await readSessions(), String(titleId)))
  handle('journal:set', (_e, titleId: string, patch: unknown) => {
    const id = String(titleId)
    if (!findGame(id) || !patch || typeof patch !== 'object') return state
    const p = patch as Record<string, unknown>
    const clean: { status?: GameStatus | null; note?: string | null } = {}
    if (p.status === null || isGameStatus(p.status)) clean.status = p.status
    if (p.note === null || typeof p.note === 'string') clean.note = p.note
    settings.journal = updateJournal(settings.journal, id, clean)
    return libraryEdited()
  })
  handle('settings:screensaver', async (_e, on: boolean) => {
    settings.screensaver = !!on
    await saveSettings()
    return appSettings()
  })
  handle('settings:autoBackup', async (_e, on: boolean) => {
    settings.autoBackup = !!on
    await saveSettings()
    return appSettings()
  })
  handle('power', (_e, action: string) => {
    if (action === 'sleep' || action === 'restart' || action === 'shutdown') return power(action)
    return null
  })
  handle('stream:is', () => streamMode)
  handle('stream:exit', () => setStreamMode(false))
  handle('game:delete', (_e, titleId: string, paths?: string[]) =>
    deleteGameFiles(String(titleId), Array.isArray(paths) ? paths.map(String) : undefined)
  )
  handle('eden:status', () => edenStatus())
  handle('eden:check', () => checkEden())
  handle('eden:install', () => installEden())
  handle('eden:focus', () => focusEden())
  handle('eden:tune', () => edenTunePlan())
  handle('eden:tune:apply', () => changeEdenTune(false))
  handle('eden:tune:undo', () => changeEdenTune(true))
  handle('app:update:status', () => appUpdateStatus())
  handle('app:update:check', () => checkAppUpdate())
  handle('app:update:install', () => installAppUpdate())
  handle('eden:pick', async () => {
    const res = await dialog.showOpenDialog(win!, {
      title: t('Selecciona eden.exe'),
      properties: ['openFile'],
      filters: [{ name: 'Eden', extensions: ['exe'] }]
    })
    if (!res.canceled && res.filePaths[0]) {
      settings.edenExe = res.filePaths[0]
      await saveSettings()
      sendEdenStatus()
    }
    return scan()
  })
  handle('shell:open', (_e, url: string) => {
    // Solo enlaces web: nada de rutas locales ni otros protocolos.
    if (/^https:\/\//i.test(String(url))) return shell.openExternal(String(url))
  })

  handle('image:tint', (_e, url: string) => tintOf(String(url), join(app.getPath('userData'), 'thumbs')))
  handle('home:rows', () => homeRows())
  handle('home:remote', () => homeRemoteRows())
  handle('search:all', (_e, text: string) => searchAll(String(text ?? '')))

  handle('catalog:query', (_e, q: CatalogQuery) =>
    queryCatalog(titledb.all(), q ?? {}, ownedSet(), wishedSet(), soldMap(), critics.scores())
  )
  handle('wishlist:list', () =>
    wishlistItems(settings.wishlist, titledb.all(), ownedSet(), soldMap(), critics.scores())
  )
  handle('catalog:genres', () => genresOf(titledb.all()))
  handle('catalog:years', () => yearsOf(titledb.all()))
  handle('catalog:meta', (_e, titleId: string) => titledb.get(String(titleId)))
  handle('catalog:rating', async (_e, titleId: string, detailed?: boolean) => {
    const id = String(titleId)
    if (id.startsWith('addon:')) return null
    const m = titledb.get(id)
    return m ? critics.rating(m, !!detailed) : critics.cached(id)
  })
  handle('catalog:price', (_e, nsuId: number) => getPrice(Number(nsuId)))
  handle('catalog:similar', (_e, titleId: string) => {
    const m = titledb.get(String(titleId))
    return m ? similarTo(titledb.all(), m, 20).map((x) => toItem(x, ownedSet(), wishedSet(), undefined, critics.scores())) : []
  })
  handle('calendar:month', (_e, month: string, wishlistOnly: boolean) =>
    calendarMonth(
      titledb.all(),
      /^\d{4}-\d{2}$/.test(String(month)) ? String(month) : today().slice(0, 7),
      ownedSet(),
      wishedSet(),
      !!wishlistOnly,
      critics.scores()
    )
  )
  handle('wishlist:has', (_e, titleId: string) => settings.wishlist.includes(String(titleId)))
  handle('wishlist:toggle', async (_e, titleId: string) => {
    const id = String(titleId)
    const has = settings.wishlist.includes(id)
    settings.wishlist = has ? settings.wishlist.filter((x) => x !== id) : [...settings.wishlist, id]
    await saveSettings()
    if (win && !win.isDestroyed()) win.webContents.send('wishlist:changed')
    return !has
  })

  handle('settings:get', () => appSettings())
  handle('settings:fullscreen', async (_e, on: boolean) => {
    settings.fullscreen = !!on
    await saveSettings()
    return appSettings()
  })
  handle('settings:hideAdult', async (_e, on: boolean) => {
    settings.hideAdult = !!on
    await saveSettings()
    return appSettings()
  })
  handle('settings:sounds', async (_e, on: boolean) => {
    settings.sounds = !!on
    await saveSettings()
    return appSettings()
  })
  handle('settings:openAtLogin', async (_e, on: boolean) => {
    settings.openAtLogin = !!on
    applyLoginItem()
    await saveSettings()
    return appSettings()
  })
  handle('settings:theme', async (_e, mode: ThemeMode) => {
    if (mode !== 'system' && mode !== 'light' && mode !== 'dark') throw new Error(t('Tema no válido.'))
    settings.theme = mode
    applyTheme()
    await saveSettings()
    return appSettings()
  })
  handle('settings:streamingApp', async (_e, on: boolean) => {
    settings.streamingApp = !!on
    await saveSettings()
    sunshineAppError = undefined
    if (settings.streamingApp) {
      const res = await syncStreamingApp()
      sunshineAppError = res.ok ? undefined : res.error
    }
    void pushSunshineStatus()
    return appSettings()
  })
  handle('settings:stopShortcut', async (_e, on: boolean) => {
    settings.stopShortcut = !!on
    await saveSettings()
    applyStopShortcut()
    return appSettings()
  })
  handle('settings:pad', async (_e, config: unknown) => {
    settings.pad = normalizePadConfig(config)
    await saveSettings()
    applyStopShortcut()
    return appSettings()
  })
  handle('settings:language', async (_e, lang: unknown) => {
    if (!isLang(lang) || lang === settings.language) return appSettings()
    settings.language = lang
    setLang(lang)
    settings.collections = normalizeCollections(settings.collections)
    await saveSettings()
    refreshTrayMenu()
    // El catálogo del otro idioma puede no estar aún: se usa el que haya y se descarga detrás.
    await titledb.load()
    await scan()
    const result = appSettings()
    setTimeout(() => {
      loadMainPage()
      if (titledb.isStale()) void updateTitleDb().then((next) => win?.webContents.send('library:changed', next))
    }, 50)
    return result
  })
  handle('eden:openAlone', () => {
    if (running) return { ok: false, error: t('Cierra antes el juego que tienes abierto.') }
    const exe = settings.edenExe
    if (!exe || !existsSync(exe)) return { ok: false, error: t('No se encuentra Eden. Elígelo en Ajustes → General.') }
    const child = spawn(exe, [], { detached: true, stdio: 'ignore', cwd: dirname(exe) })
    child.on('error', () => {})
    child.unref()
    return { ok: true }
  })
  handle('sunshine:status', () => currentSunshineStatus())
  handle('sunshine:check', () => checkSunshineAndPush())
  handle('sunshine:install', () => installSunshineAndPush())
  handle('sunshine:installVigem', () => installVigemAndPush())
  handle('sunshine:panel', () => shell.openExternal(SUNSHINE_PANEL_URL))
  handle('sunshine:resync', async () => {
    const res = await syncStreamingApp()
    sunshineAppError = res.ok ? undefined : res.error
    return pushSunshineStatus()
  })
  handle('window:fullscreen', () => {
    if (win) win.setFullScreen(!win.isFullScreen())
    return win?.isFullScreen() ?? false
  })
  handle('window:isFullscreen', () => win?.isFullScreen() ?? false)
  handle('games:import', (_e, paths?: unknown) =>
    importGames(Array.isArray(paths) ? paths.filter((p): p is string => typeof p === 'string') : undefined)
  )
  handle('window:close', () => {
    win?.close()
  })
  handle('settings:addDir', async () => {
    const res = await dialog.showOpenDialog(win!, { title: t('Añadir carpeta de juegos'), properties: ['openDirectory'] })
    const dir = res.filePaths[0]
    if (!res.canceled && dir && !settings.extraDirs.includes(dir)) {
      settings.extraDirs.push(dir)
      await saveSettings()
      win?.webContents.send('library:changed', await scan())
    }
    return appSettings()
  })
  handle('settings:removeDir', async (_e, dir: string) => {
    settings.extraDirs = settings.extraDirs.filter((d) => d !== dir)
    await saveSettings()
    win?.webContents.send('library:changed', await scan())
    return appSettings()
  })
  // Solo abre carpetas conocidas por la app, no rutas arbitrarias del renderer.
  // Solo ficheros de un juego de la biblioteca: la interfaz manda el Title ID, no una ruta.
  handle('game:reveal', (_e, titleId: string) => {
    const g = state.games.find((x) => x.titleId === String(titleId))
    const f = g?.baseFile ?? g?.updates[0] ?? g?.dlc[0]
    if (f) shell.showItemInFolder(f.path)
  })
  handle('shell:openFolder', (_e, which: string) => {
    if (which === 'downloads') return shell.openPath(downloads.folder)
    if (which === 'data') return shell.openPath(app.getPath('userData'))
  })

  handle('addons:list', () => listAddons())
  handle('addons:install', (_e, url: string) => installAddon(url))
  handle('addons:remove', (_e, source: string) => removeAddon(String(source)))
  handle('addons:catalog', (_e, source: string, catalogId: string, search?: string) =>
    addonBySource(String(source)).catalog(String(catalogId), search ? String(search) : undefined)
  )
  handle('addons:meta', (_e, source: string, id: string, type?: string) =>
    addonBySource(String(source)).meta(String(id), type ? String(type) : undefined)
  )
  handle('addons:sources', (_e, source: string | null, id: string, type?: string) =>
    addonSources(source ? String(source) : null, String(id), type ? String(type) : undefined)
  )
  handle('addons:download', async (_e, source: string, meta: AddonMeta, src: AddonSource) => {
    // El renderer reenvía datos del addon: se vuelven a validar aquí.
    const m = sanitizeMeta(meta)
    const s = sanitizeSource(src)
    if (!m || !s) return { ok: false, key: '', error: t('Datos de descarga no válidos') }
    addonBySource(String(source))
    try {
      const key = await downloads.enqueue(String(source), m, s)
      return { ok: true, key }
    } catch (err) {
      return { ok: false, key: '', error: String(err).replace(/^Error: /, '') }
    }
  })
  handle('downloads:list', () => downloads.queue())
  handle('downloads:pause', (_e, key: string) => downloads.pause(String(key)))
  handle('downloads:resume', (_e, key: string) => downloads.resume(String(key)))
  handle('downloads:cancel', (_e, key: string) => downloads.cancel(String(key)))
  handle('downloads:clear', () => downloads.clearFinished())
  handle('addons:installedKey', (_e, source: string, metaId: string) => {
    const item = downloads.find(String(source), String(metaId))
    return item && fileSize(item.path) != null && isHomebrewFile(item.path) ? item.key : null
  })
}

/* ---------- Ventana ---------- */

/** Registra (o quita) Okio del inicio de sesión de Windows. */
function applyLoginItem(): void {
  if (process.env.OKIO_OFFSCREEN === '1') return
  // Sin empaquetar, Windows tiene que lanzar electron.exe con la carpeta de la app.
  const args = app.isPackaged ? [] : [app.getAppPath()]
  // Quita el registro que hacía la app con su nombre anterior, para que no se abra dos veces.
  app.setLoginItemSettings({ openAtLogin: false, path: process.execPath, args, name: 'zipert' })
  app.setLoginItemSettings({ openAtLogin: settings.openAtLogin, path: process.execPath, args, name: 'Okio' })
}

/** Carga la interfaz en el idioma elegido (la página lo lee de su dirección). */
function loadMainPage(): void {
  if (!win) return
  // Fuera de pantalla (pruebas) Windows le da el foco igual: sin «nopads» leería el mando de quien esté jugando.
  const query: Record<string, string> = { lang: settings.language, ...(process.env.OKIO_OFFSCREEN === '1' ? { nopads: '1' } : {}) }
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/?${new URLSearchParams(query)}`)
  else void win.loadFile(join(__dirname, '../renderer/index.html'), { query })
}

function createWindow(): void {
  const area = screen.getPrimaryDisplay().workAreaSize
  const saved = restoreBounds(settings.window, screen.getAllDisplays().map((d) => d.workArea))
  win = new BrowserWindow({
    // Sin barra de título de Windows: la cabecera de Okio hace de barra, con su propio botón de cerrar.
    titleBarStyle: 'hidden',
    width: Math.min(1400, Math.round(area.width * 0.9)),
    height: Math.min(900, Math.round(area.height * 0.9)),
    center: !saved,
    // La ventana vuelve donde estaba (si esa pantalla sigue conectada).
    ...(saved ? { x: saved.x, y: saved.y, width: saved.width, height: saved.height } : {}),
    minWidth: 900,
    minHeight: 600,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1E1F24' : '#ECEDF0',
    autoHideMenuBar: true,
    title: 'Okio',
    // Icono de la ventana y de la barra de tareas (el logo del sillón).
    icon: resourceFile('icon.ico'),
    // Se muestra cuando ya está pintada (ready-to-show), sin parpadeo al abrir.
    show: false,
    // Modo móvil (--stream desde Moonlight): arranca a pantalla completa.
    ...(streamMode ? { fullscreen: true } : {}),
    // OKIO_OFFSCREEN=1: render sin ventana en pantalla (offscreen de Electron), para pruebas por CDP.
    ...(process.env.OKIO_OFFSCREEN === '1' ? { skipTaskbar: true, width: 1440, height: 900 } : {}),
    webPreferences: {
      // El combo del mando se lee con un temporizador: no debe frenarse cuando Eden tapa la ventana.
      backgroundThrottling: false,
      ...(process.env.OKIO_OFFSCREEN === '1' ? { offscreen: true } : {}),
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: false,
      nodeIntegration: false
    }
  })
  if (process.env.OKIO_OFFSCREEN !== '1') {
    win.once('ready-to-show', () => {
      if (streamMode) win?.setFullScreen(true)
      else if (saved?.maximized) win?.maximize()
      win?.show()
    })
    // Al cerrar, Okio se oculta a la bandeja del sistema y sigue vivo en segundo plano.
    // Solo se cierra de verdad desde la bandeja (Salir), un apagado de Windows o app.quit(),
    // que fijan allowClose. En modo móvil tampoco: se cerró la sesión de Moonlight.
    win.on('close', (e) => {
      if (!allowClose && !streamMode) {
        e.preventDefault()
        // Guarda el tamaño/posición ahora por si luego se mata el proceso.
        if (win && !win.isFullScreen()) {
          settings.window = { ...win.getNormalBounds(), maximized: win.isMaximized() }
          writeFileSync(settingsPath(), JSON.stringify(settings, null, 2))
        }
        win?.hide()
        if (!trayHintShown) {
          trayHintShown = true
          if (Notification.isSupported()) {
            new Notification({
              title: t('Okio sigue en segundo plano'),
              body: t('Vuelve desde el icono de la bandeja (abajo a la derecha).'),
              icon: resourceFile('icon.png'),
              silent: true
            }).show()
          }
        }
        return
      }
      // Al cerrar de verdad se guarda dónde estaba (el tamaño normal, no el maximizado).
      if (!win || win.isFullScreen()) return
      settings.window = { ...win.getNormalBounds(), maximized: win.isMaximized() }
      writeFileSync(settingsPath(), JSON.stringify(settings, null, 2))
    })
  }
  const sendFullscreen = () => win?.webContents.send('window:fullscreen', win.isFullScreen())
  win.on('focus', () => void refreshEdenPresence())
  win.on('enter-full-screen', sendFullscreen)
  win.on('leave-full-screen', sendFullscreen)
  // Los enlaces y ventanas nuevas se abren en el navegador, no dentro de la app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  loadMainPage()
}

/** Icono en la bandeja de Windows: al cerrar la ventana Okio sigue aquí. */
function createTray(): void {
  if (tray) return
  const icon = nativeImage.createFromPath(resourceFile('icon.png'))
  // Windows tamaños 16/32; dejamos que Electron escale la png.
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon.resize({ width: 16, height: 16 }))
  tray.setToolTip('Okio')
  refreshTrayMenu = (): void => {
    const visible = !!win && win.isVisible()
    tray?.setContextMenu(
      Menu.buildFromTemplate([
        { label: visible ? t('Ocultar Okio') : t('Mostrar Okio'), click: () => toggleFromTray() },
        { type: 'separator' },
        {
          label: t('Salir'),
          click: () => {
            allowClose = true
            app.quit()
          }
        }
      ])
    )
  }
  tray.on('click', () => toggleFromTray())
  win?.on('show', () => refreshTrayMenu())
  win?.on('hide', () => refreshTrayMenu())
  refreshTrayMenu()
}

function toggleFromTray(): void {
  if (!win) return
  if (win.isVisible() && !win.isMinimized()) {
    win.hide()
  } else {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }
}

// La app se llamaba Zipert: antes de abrir nada, sus carpetas pasan a llamarse Okio.
const localAppData = process.env.LOCALAPPDATA ?? join(app.getPath('home'), 'AppData', 'Local')
migrateFromZipert({ appData: app.getPath('appData'), home: app.getPath('home'), localAppData })
app.setName('Okio')
// Windows solo muestra notificaciones de una app con identificador propio.
// En desarrollo usa otro: si lo compartiera, la barra de tareas mostraría «Electron» en la app instalada.
app.setAppUserModelId(app.isPackaged ? 'app.okio' : 'app.okio.dev')
// Si la carpeta vieja estaba en uso (otra ventana abierta), se sigue usando; se moverá en el próximo arranque.
// OKIO_USER_DATA usa otra carpeta de datos (pruebas): sin ella, --user-data-dir no sirve porque esta línea lo pisa.
app.setPath('userData', process.env.OKIO_USER_DATA || dirToUse(join(app.getPath('appData'), 'zipert'), join(app.getPath('appData'), 'Okio')))

// Una sola ventana de Okio: si se abre otra vez (por ejemplo, al iniciar sesión con la app ya abierta), se trae al frente.
if (process.env.OKIO_OFFSCREEN !== '1' && !app.requestSingleInstanceLock()) app.exit(0)
app.on('second-instance', (_e, argv) => {
  // Moonlight abre "Okio" (--stream) con Okio ya abierto en el PC: se pasa a modo móvil.
  if (!win) return
  if (isStreamArg(argv) && !streamMode) setStreamMode(true)
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
})

// Tiene que registrarse antes de que la app esté lista.
registerThumbScheme()

// Los sonidos de la interfaz deben sonar aunque solo se use el mando: para Chromium, pulsar un
// botón del mando no es un «gesto del usuario» y el audio se quedaba bloqueado hasta un clic o una tecla.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

app.whenReady().then(async () => {
  handleThumbs(join(app.getPath('userData'), 'thumbs'))
  handleLocalImages()
  titledb = new TitleDb(join(app.getPath('userData'), 'titledb'))
  // En la carpeta de usuario y no en Documentos: Documentos suele estar en OneDrive.
  // Con OKIO_USER_DATA (pruebas), dentro de esa carpeta: si no, una copia de pruebas reanudaría
  // la cola de descargas real y escribiría en los mismos ficheros que el Okio instalado.
  const downloadsDir = process.env.OKIO_USER_DATA
    ? join(process.env.OKIO_USER_DATA, 'downloads')
    : dirToUse(join(app.getPath('home'), 'Zipert'), join(app.getPath('home'), 'Okio'))
  renameFile(join(downloadsDir, 'zipert-installed.json'), join(downloadsDir, 'okio-installed.json'))
  renameFile(join(downloadsDir, 'zipert-queue.json'), join(downloadsDir, 'okio-queue.json'))
  downloads = new Downloads(downloadsDir)
  bestsellers = new BestSellers(join(app.getPath('userData'), 'bestsellers'))
  critics = new Critics(join(app.getPath('userData'), 'critics'))
  // Primero solo los ajustes (el tema de la ventana); la ventana se abre ya con la pantalla de arranque.
  await loadSettings()
  registerIpc()
  createWindow()
  if (!streamMode) createTray()
  await Promise.all([titledb.load(), downloads.load(), bestsellers.load(), critics.load()])
  // En segundo plano: si la lista cambia, Inicio se vuelve a pedir.
  const before = bestsellers.get()
  bestsellers.refresh().then((list) => {
    if (list !== before) win?.webContents.send('library:changed', state)
  })
  if (!settings.edenExe) {
    settings.edenExe = await findEdenExe()
    if (settings.edenExe) await saveSettings()
  }
  await scan()
  applyLoginItem()
  applyStopShortcut()
  markReady()
  // En segundo plano: si Eden usa otra gráfica que la última vez, ofrece ajustarlo.
  if (!streamMode) void offerEdenTune(false).catch(() => {})
  // En segundo plano: mantiene la entrada "Okio" en Sunshine si está activado.
  if (settings.streamingApp) {
    void syncStreamingApp().then((res) => {
      sunshineAppError = res.ok ? undefined : res.error
    })
  }
  // En segundo plano: si Sunshine está instalado y falta ViGEmBus (el mando virtual que usa
  // para recibir los controles del móvil), se instala solo. Pide UAC una vez.
  if (!streamMode) {
    void (async () => {
      const st = await currentSunshineStatus()
      if (st.installed && st.vigem === false) {
        await installVigem(() => {
          void pushSunshineStatus()
        })
        await pushSunshineStatus()
      }
    })()
  }
  downloads.onProgress = (p: DownloadProgress) => win?.webContents.send('download:progress', p)
  // Al terminar una descarga, la biblioteca se vuelve a escanear para que aparezca.
  downloads.onDone = () => {
    scan().then((next) => win?.webContents.send('library:changed', next))
  }
  downloads.start()
  // En segundo plano: avisa si hay versión nueva de Eden o de Okio. Si falla, no pasa nada.
  checkEden()
  void checkAppUpdate()
  if (titledb.isStale()) {
    // En segundo plano: la biblioteca ya se ve con nombres de fichero mientras tanto.
    const refresh = async () => {
      const next = await updateTitleDb()
      win?.webContents.send('library:changed', next)
    }
    // La página puede haber terminado de cargar ya (la ventana se abre antes).
    if (win?.webContents.isLoading()) win.webContents.once('did-finish-load', refresh)
    else refresh()
  }
})

// Un cierre pedido desde fuera (apagado de Windows, app.quit) no debe quedarse esperando al modal.
app.on('before-quit', () => {
  allowClose = true
})
app.on('will-quit', () => {
  globalShortcut.unregisterAll()
  tray?.destroy()
  tray = null
})
// No se cierra la app aunque se destruya la ventana: con la bandeja, Okio sigue vivo
// hasta que se pulse Salir allí o lo cierre el sistema. En modo móvil sí (no hay bandeja).
app.on('window-all-closed', () => { if (streamMode) app.quit() })
