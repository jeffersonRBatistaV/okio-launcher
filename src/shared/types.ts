import type { Lang } from './i18n.ts'
import type { PadConfig } from './pad-config.ts'
import type { GameStatus } from './journal.ts'
import type { EdenTunePlan, TuneReason } from './eden-tune.ts'

export type { GameStatus } from './journal.ts'

export type ContentKind = 'base' | 'update' | 'dlc'

/** Un fichero de juego encontrado en disco (NSP/XCI/NSZ/XCZ). */
export interface GameFile {
  path: string
  fileName: string
  titleId: string
  kind: ContentKind
  /** Versión numérica de Switch (p. ej. 131072 = v2.0), si se conoce. */
  version: number | null
  size: number
  /** Fecha de modificación del fichero (ms). */
  mtime?: number
}

/** Metadatos de un título, extraídos de titledb. */
export interface TitleMeta {
  titleId: string
  nsuId: number
  name: string
  publisher: string | null
  description: string | null
  intro: string | null
  releaseDate: string | null
  genres: string[]
  players: number | null
  languages: string[]
  ageRating: number | null
  ratingContent: string[]
  iconUrl: string | null
  bannerUrl: string | null
  screenshots: string[]
  size: number | null
}

/** Una reseña destacada de un medio de crítica. */
export interface CriticReview {
  quote: string
  score: number
  publication: string
  author: string | null
  date: string | null
  url: string | null
}

/** Puntuación de la crítica de un juego (por ahora, Metacritic). */
export interface CriticRating {
  source: 'metacritic'
  /** Nota de 0 a 100. */
  score: number
  url: string | null
  /** Slug de la ficha en Metacritic, para pedir el detalle. */
  slug: string | null
  reviewCount: number | null
  positive: number | null
  mixed: number | null
  negative: number | null
  /** Frase que resume la nota ("Aclamación universal", etc.). */
  verdict: string | null
  reviews: CriticReview[]
}

/** Un juego de la biblioteca: el base con sus updates y DLC agrupados. */
export interface Game {
  titleId: string
  name: string
  baseFile: GameFile | null
  updates: GameFile[]
  dlc: GameFile[]
  meta: TitleMeta | null
  /** Segundos jugados según Eden. */
  playSeconds: number
  /** Última vez jugado (ms), por guardados de Eden o lanzamientos desde Okio. */
  lastPlayed: number | null
  /** Fecha del fichero base (ms): cuándo se añadió a la biblioteca. */
  addedAt: number | null
  /** Nombre o portada puestos a mano por el usuario (los originales están en meta). */
  custom?: { name?: string; cover?: string }
  /** En qué punto vas con el juego (diario). */
  status?: GameStatus
  /** Nota propia sobre el juego. */
  note?: string
}

/** Una colección propia ("Favoritos" siempre existe, con id "fav"). */
export interface Collection {
  id: string
  name: string
  titleIds: string[]
}

/** Copia de seguridad de la partida guardada de un juego. */
export interface SaveBackup {
  id: string
  createdAt: number
  /** Bytes de la partida copiada. */
  size: number
  /** auto: al cerrar el juego; manual: pedida; restore: la partida que había antes de restaurar otra. */
  reason: 'auto' | 'manual' | 'restore'
  fingerprint?: string
  /** Nombre del PC que hizo la copia (para las copias en la nube). */
  device?: string
}

export type CloudProvider = 'onedrive' | 'gdrive' | 'custom'

/** Una carpeta sincronizada por una nube (o elegida a mano). */
export interface CloudFolder {
  provider: CloudProvider
  label: string
  path: string
}

/** Copia de otro PC más nueva que la partida de aquí, ofrecida antes de jugar. */
export interface CloudOffer {
  titleId: string
  name: string
  backupId: string
  device: string
  createdAt: number
}

/** Un mod de Eden (carpeta en load/<TitleID>/). */
export interface GameMod {
  name: string
  enabled: boolean
  /** Qué trae: exefs, romfs, romfs_ext, cheats. */
  parts: string[]
  addedAt: number | null
}

/** Una captura de Eden de un juego. */
export interface GameShot {
  url: string
  file: string
  mtime: number
}

/** Todo lo de un juego que vive en los datos de Eden: partidas, copias, mods y capturas. */
export interface GameExtras {
  hasSave: boolean
  backups: SaveBackup[]
  mods: GameMod[]
  modsDir: string | null
  shots: GameShot[]
  /** Nombre de la nube donde están las copias, o null si están en este PC. */
  cloud: string | null
}

/** Una partida lanzada desde Okio (ms). */
export interface PlaySession {
  titleId: string
  start: number
  end: number
}

export interface PlayStats {
  sessions: number
  totalSeconds: number
  weekSeconds: number
  averageSessionSeconds: number
  /** Los últimos 7 días, de más antiguo a hoy. */
  last7: { day: number; seconds: number }[]
  /** Días seguidos jugando hasta hoy. */
  streak: number
  longestStreak: number
  topThisMonth: { titleId: string; seconds: number }[]
  /** Primera sesión apuntada, o null. */
  since: number | null
}

/** Partidas de un solo juego lanzadas desde Okio. */
export interface GamePlayStats {
  sessions: number
  totalSeconds: number
  averageSeconds: number
  longestSeconds: number
  firstPlayed: number | null
  /** Días distintos en los que se jugó. */
  days: number
  /** Las últimas partidas, de la más nueva a la más vieja. */
  recent: { start: number; seconds: number }[]
}

export type PowerAction ='sleep' | 'restart' | 'shutdown'

export interface TitleDbStatus {
  state: 'ok' | 'missing' | 'downloading' | 'error'
  updatedAt: string | null
  count: number
  error?: string
}

export interface LibraryState {
  games: Game[]
  edenExe: string | null
  /** Había un Eden configurado y se borró o se movió: se ofrece restaurarlo. */
  edenMissing: boolean
  gameDirs: string[]
  titledb: TitleDbStatus
  /** Ficheros que no se pudieron identificar. */
  unidentified: string[]
  collections: Collection[]
}

/* ---------- Catálogo ---------- */

export interface CatalogItem {
  titleId: string
  name: string
  iconUrl: string | null
  publisher: string | null
  releaseDate: string | null
  owned: boolean
  wished: boolean
  /** Millones de copias vendidas (lista de Wikipedia), si está entre los más vendidos. */
  sold?: number | null
  /** Nota de la crítica (Metacritic, 0-100), si ya se conoce. */
  metascore?: number | null
}

export type CatalogSort = 'recent' | 'upcoming' | 'name' | 'size' | 'bestsellers'

export interface CatalogQuery {
  search?: string
  genre?: string | null
  wishlistOnly?: boolean
  /** Mínimo de jugadores (2 = multijugador local). */
  minPlayers?: number | null
  year?: number | null
  publisher?: string | null
  /** Oculta los juegos que ya tienes. */
  hideOwned?: boolean
  sort?: CatalogSort
  offset?: number
  limit?: number
}

export interface CatalogPage {
  items: CatalogItem[]
  total: number
}

/** Una fila de la pantalla de Inicio. */
export interface HomeRow {
  id: string
  title: string
  subtitle?: string
  kind: 'library' | 'catalog' | 'addon'
  games?: Game[]
  items?: (CatalogItem & { price?: Price | null })[]
  addon?: { source: string; catalogId: string; metas: AddonMeta[] }
  /** Para el enlace "Ver todo" a Descubrir. */
  discover?: CatalogQuery
}

export interface CalendarMonth {
  /** "2026-12" */
  month: string
  days: { date: string; items: CatalogItem[] }[]
  /** Meses con algún lanzamiento, para la navegación. */
  first: string
  last: string
}

export interface SearchResults {
  library: Game[]
  catalog: CatalogItem[]
  addons: { source: string; catalogId: string; catalogName: string; metas: AddonMeta[] }[]
}

export interface AppSettings {
  /** Versión de Okio (package.json). */
  appVersion: string
  edenExe: string | null
  fullscreen: boolean
  extraDirs: string[]
  downloadsDir: string
  hideAdult: boolean
  sounds: boolean
  openAtLogin: boolean
  theme: ThemeMode
  /** Mantener la entrada "Okio" en la lista de apps de Sunshine. */
  streamingApp: boolean
  /** Atajo global Ctrl+Alt+Q y combo Back + Start para cerrar el juego. */
  stopShortcut: boolean
  /** Salvapantallas con tus juegos tras unos minutos sin tocar nada. */
  screensaver: boolean
  /** Copia de la partida al cerrar cada juego. */
  autoBackup: boolean
  /** Botones del mando y combo para cerrar el juego. */
  pad: PadConfig
  /** Idioma de la interfaz y del catálogo. */
  language: Lang
  /** Carpeta de la nube donde van las copias de las partidas; null = solo en este PC. */
  cloudSaves: (CloudFolder & { available: boolean }) | null
  /** Nombre de este PC en las copias. */
  deviceName: string
}

/** Tema de la interfaz: el de Windows, o claro / oscuro fijo. */
export type ThemeMode = 'system' | 'light' | 'dark'

export interface Price {
  regular: string | null
  sale: string | null
  saleEnds: string | null
  status: string
}

/* ---------- Addons (protocolo tipo Stremio) ---------- */

export type AddonResource = 'catalog' | 'meta' | 'source'

export interface AddonCatalog {
  id: string
  name: string
  /** Tipo Stremio (movie, series, anime, other…). */
  type?: string
  /** Id original en el addon cuando el id interno lleva el tipo delante. */
  remoteId?: string
  /** Extras que acepta el catálogo (search, skip…). */
  extra?: string[]
}

/** GET {base}/manifest.json */
export interface AddonManifest {
  id: string
  name: string
  version: string
  description?: string
  logo?: string
  background?: string
  resources: AddonResource[]
  catalogs: AddonCatalog[]
  /** Tipos Stremio que acepta el addon (movie, series, game…). */
  types?: string[]
  /**
   * Prefijos de id que el addon sabe resolver en /meta y /source.
   * Un addon que acepte Title IDs de Switch declara "0100".
   */
  idPrefixes?: string[]
  /** Usa las rutas /{recurso}/{tipo}/{id}.json del protocolo de Stremio. */
  stremio?: boolean
}

/** Elemento de GET {base}/catalog/{catalogId}.json → { metas: AddonMeta[] } */
export interface AddonMeta {
  id: string
  type?: string
  name: string
  poster?: string
  background?: string
  description?: string
  author?: string
  genres?: string[]
  releaseDate?: string
  screenshots?: string[]
  license?: string
  version?: string
}

/** Elemento de GET {base}/source/{id}.json o /stream/{type}/{id}.json */
export interface AddonSource {
  name: string
  /** Descarga directa: solo https (o http a localhost). Ausente en torrents. */
  url?: string
  fileName: string
  size?: number
  /** Si url es un .zip: ruta dentro del zip del fichero ejecutable (.nro/.nsp). */
  extract?: string
  /** Torrent: info hash SHA-1 en hexadecimal (40 caracteres). */
  infoHash?: string
  /** Torrent: índice del fichero dentro del torrent. */
  fileIdx?: number
  /** Torrent: URLs announce de los trackers. */
  trackers?: string[]
  /** Texto informativo del addon (seeders, proveedor, tamaño…). */
  description?: string
}

export interface AddonInfo {
  /** URL base del addon, o "builtin:<id>". */
  source: string
  builtin: boolean
  manifest: AddonManifest | null
  error?: string
}

export type DownloadState = 'queued' | 'downloading' | 'paused' | 'extracting' | 'done' | 'error' | 'canceled'

export interface DownloadProgress {
  key: string
  name: string
  poster?: string
  fileName: string
  received: number
  total: number
  /** Bytes por segundo (media suavizada). */
  speed: number
  /** 'removed': ya no está en la lista (cancelada o limpiada). */
  state: DownloadState | 'removed'
  error?: string
  /** Se puede pausar, cancelar y reanudar (HTTP y torrents; no mientras se extrae). */
  pausable: boolean
  /** Torrent: peers conectados ahora mismo. */
  peers?: number
  /** Qué está haciendo ahora, si no es simplemente descargar ("Buscando peers…", "Comprobando 40 %"). */
  detail?: string
  torrent?: boolean
  /** Si es un homebrew, la clave con la que se lanza desde la biblioteca. */
  homebrewKey?: string
  finishedAt?: number
}

export interface EdenStatus {
  /** null si no hay o ya no está en su sitio. */
  exe: string | null
  /** Había un Eden configurado y se borró o se movió. */
  missing: boolean
  /** Deducida de la ruta; null si no se sabe. */
  version: string | null
  /** Instalado por Okio (en %LOCALAPPDATA%\\Okio\\eden). */
  managed: boolean
  /** Eden portable: sus datos están junto al exe y no se puede actualizar desde aquí. */
  portable: boolean
  latest: string | null
  updateAvailable: boolean
  checkError?: string
  installing: { received: number; total: number } | null
  installError?: string
  /** Juego abierto ahora desde Okio; loading mientras Okio tapa la pantalla de carga del emulador. */
  running: { titleId: string; name: string; startedAt: number; loading: boolean } | null
}

/** Estado de actualizaciones de la propia app (releases de GitHub). */
export interface AppUpdateStatus {
  current: string
  latest: string | null
  updateAvailable: boolean
  releaseUrl: string | null
  checkError?: string
  downloading: { received: number; total: number } | null
  installing: boolean
  installError?: string
}

/** Estado de Sunshine (PC) para la pestaña Móvil. */
export interface SunshineStatus {
  installed: boolean
  exe: string | null
  version: string | null
  /** Sunshine está escuchando en localhost:47990. */
  active: boolean
  latest: string | null
  updateAvailable: boolean
  checkError?: string
  downloading: { received: number; total: number } | null
  installError?: string
  /** apps.json que usa Sunshine, si se encuentra. */
  configPath: string | null
  /** Si la entrada "Okio" está en apps.json; null si no se sabe. */
  appRegistered: boolean | null
  /** La entrada existe y apunta a esta instalación de Okio. */
  appCurrent: boolean
  /** Hay que reiniciar Sunshine para que lea la entrada nueva. */
  restartHint: boolean
  /** Error al escribir la entrada "Okio" en apps.json. */
  appError?: string
  /** Driver ViGEmBus instalado; sin él Sunshine no puede recibir mandos del móvil. */
  vigem: boolean | null
  vigemDownloading: { received: number; total: number } | null
  vigemInstalling: boolean
  vigemError?: string
  panelUrl: string
  lanIps: string[]
}

export interface Api {
  getLibrary(): Promise<LibraryState>
  rescan(): Promise<LibraryState>
  updateTitleDb(): Promise<LibraryState>
  /**
   * Abre un juego. Si en la nube hay una partida más nueva de otro PC y no se dice qué hacer,
   * no lo abre: devuelve pending y avisa a la ventana con onCloudOffer.
   * cloud: 'use' restaura antes esa copia; 'local' juega con la partida de aquí.
   */
  launch(titleId: string, cloud?: 'use' | 'local'): Promise<{ ok: boolean; error?: string; pending?: boolean }>
  onCloudOffer(cb: (offer: CloudOffer) => void): () => void
  /** Nubes encontradas en este PC. */
  cloudDetect(): Promise<CloudFolder[]>
  /** Elige dónde van las copias: una nube detectada, 'pick' para elegir carpeta, o null para dejarlas en este PC. */
  setCloudSaves(target: CloudFolder | 'pick' | null): Promise<AppSettings>
  /** Copia a la nube las copias que había en este PC. */
  cloudMigrate(): Promise<{ copied: number; error?: string }>
  /**
   * Mueve a la Papelera ficheros de un juego de la biblioteca (todos si no se indican).
   * Solo acepta rutas que pertenezcan a ese juego.
   */
  deleteGameFiles(titleId: string, paths?: string[]): Promise<{ removed: number; failed: string[]; library: LibraryState }>
  pickEden(): Promise<LibraryState>
  edenStatus(): Promise<EdenStatus>
  /** Vuelve a mirar la última versión publicada. */
  edenCheck(): Promise<EdenStatus>
  /** Instala Eden, o lo actualiza a la última versión. */
  edenInstall(): Promise<EdenStatus>
  /** Trae al frente la ventana del juego abierto. */
  focusEden(): Promise<void>
  onEdenStatus(cb: (s: EdenStatus) => void): () => void
  /** Configuración recomendada de Eden para este PC: qué cambiaría (no escribe nada). */
  edenTune(): Promise<EdenTunePlan>
  edenTuneApply(): Promise<{ ok: boolean; error?: string }>
  /** Devuelve los ajustes que cambió Okio a como estaban. */
  edenTuneUndo(): Promise<{ ok: boolean; error?: string }>
  onEdenTuneOffer(cb: (reason: TuneReason) => void): () => void
  /** Actualizaciones de Okio en GitHub. */
  appUpdateStatus(): Promise<AppUpdateStatus>
  appUpdateCheck(): Promise<AppUpdateStatus>
  appUpdateInstall(): Promise<AppUpdateStatus>
  onAppUpdateStatus(cb: (s: AppUpdateStatus) => void): () => void
  openExternal(url: string): Promise<void>
  onTitleDbProgress(cb: (msg: string) => void): () => void
  onLibraryChanged(cb: (state: LibraryState) => void): () => void

  /** Color dominante de una imagen (para teñir la ficha), o null. */
  tint(url: string): Promise<string | null>
  homeRows(): Promise<HomeRow[]>
  /** Filas que dependen de la red (ofertas, catálogos de addons). */
  homeRemote(): Promise<HomeRow[]>
  searchAll(text: string): Promise<SearchResults>
  calendarMonth(month: string, wishlistOnly: boolean): Promise<CalendarMonth>

  getSettings(): Promise<AppSettings>
  setFullscreen(on: boolean): Promise<AppSettings>
  setHideAdult(on: boolean): Promise<AppSettings>
  setSounds(on: boolean): Promise<AppSettings>
  setOpenAtLogin(on: boolean): Promise<AppSettings>
  setTheme(mode: ThemeMode): Promise<AppSettings>
  /** Pone o quita la ventana de Okio a pantalla completa; devuelve el estado nuevo. */
  toggleWindowFullscreen(): Promise<boolean>
  isWindowFullscreen(): Promise<boolean>
  closeWindow(): Promise<void>
  onWindowFullscreen(cb: (on: boolean) => void): () => void
  addDir(): Promise<AppSettings>
  /** Copia juegos a la carpeta de Okio y reescanea (sin rutas abre el selector). Devuelve el aviso a mostrar. */
  importGames(paths?: string[]): Promise<string | null>
  /** Ruta en disco de ficheros soltados en la ventana. */
  filePaths(files: File[]): string[]
  removeDir(dir: string): Promise<AppSettings>
  openFolder(which: 'downloads' | 'data'): Promise<void>
  /** Abre el Explorador con el fichero del juego seleccionado. */
  revealGame(titleId: string): Promise<void>

  catalogQuery(q: CatalogQuery): Promise<CatalogPage>
  /** Lista de deseos con metadatos, en el orden en que se añadieron. */
  wishlistItems(): Promise<CatalogItem[]>
  onWishlistChanged(cb: () => void): () => void
  catalogYears(): Promise<number[]>
  similar(titleId: string): Promise<CatalogItem[]>
  isWished(titleId: string): Promise<boolean>
  catalogGenres(): Promise<string[]>
  titleMeta(titleId: string): Promise<TitleMeta | null>
  /** Nota de la crítica (Metacritic); se consulta y cachea si aún no está. */
  criticRating(titleId: string, detailed?: boolean): Promise<CriticRating | null>
  price(nsuId: number): Promise<Price | null>
  toggleWish(titleId: string): Promise<boolean>

  listAddons(): Promise<AddonInfo[]>
  installAddon(url: string): Promise<AddonInfo[]>
  removeAddon(source: string): Promise<AddonInfo[]>
  addonCatalog(source: string, catalogId: string, search?: string): Promise<AddonMeta[]>
  addonMeta(source: string, id: string, type?: string): Promise<AddonMeta | null>
  /** Fuentes de un id en un addon concreto, o en todos los que lo acepten si source es null. */
  addonSources(source: string | null, id: string, type?: string): Promise<{ addon: string; addonName: string; sources: AddonSource[] }[]>
  /** Añade la fuente a la cola de descargas; no espera a que termine. */
  download(addonSource: string, meta: AddonMeta, src: AddonSource): Promise<{ ok: boolean; key: string; error?: string }>
  listDownloads(): Promise<DownloadProgress[]>
  pauseDownload(key: string): Promise<void>
  /** Reanuda una pausada o reintenta una con error. */
  resumeDownload(key: string): Promise<void>
  cancelDownload(key: string): Promise<void>
  clearDownloads(): Promise<void>
  installedKey(addonSource: string, metaId: string): Promise<string | null>
  onDownloadProgress(cb: (p: DownloadProgress) => void): () => void

  /** Estado local de Sunshine, sin consultar GitHub. */
  sunshineStatus(): Promise<SunshineStatus>
  /** Busca la última versión de Sunshine en GitHub. */
  sunshineCheck(): Promise<SunshineStatus>
  /** Descarga y abre el instalador MSI de Sunshine. */
  sunshineInstall(): Promise<SunshineStatus>
  /** Descarga e instala ViGEmBus en silencio si falta (mando virtual para el móvil). */
  sunshineInstallVigem(): Promise<SunshineStatus>
  /** Abre el panel web de Sunshine (https://localhost:47990). */
  sunshinePanel(): Promise<void>
  /** Vuelve a escribir la entrada "Okio" en apps.json. */
  sunshineResync(): Promise<SunshineStatus>
  onSunshineStatus(cb: (s: SunshineStatus) => void): () => void
  setStreamingApp(on: boolean): Promise<AppSettings>
  setStopShortcut(on: boolean): Promise<AppSettings>
  setPadConfig(config: PadConfig): Promise<AppSettings>
  /** Cambia el idioma y vuelve a cargar la ventana. */
  setLanguage(lang: Lang): Promise<AppSettings>
  /** Abre Eden sin ningún juego, para configurar ahí los controles de los juegos. */
  openEden(): Promise<{ ok: boolean; error?: string }>
  /** Cierra el juego abierto en Eden. */
  stopGame(): Promise<boolean>
  /** Deja de tapar la carga del emulador y lo pone delante; false si no estaba cargando. */
  revealEmulator(): Promise<boolean>
  /** Abre, encima del juego, el modal «¿Cerrar el juego?» (via: con qué se pidió, para mostrar sus botones). */
  askStopGame(via: 'pad' | 'keys'): Promise<void>
  /** Cierra ese modal y devuelve el foco al juego. */
  cancelStopGame(): Promise<void>
  /* ---------- Colecciones ---------- */
  /** Mete o saca un juego de una colección. */
  toggleCollection(collectionId: string, titleId: string): Promise<LibraryState>
  createCollection(name: string, titleId?: string): Promise<LibraryState>
  renameCollection(collectionId: string, name: string): Promise<LibraryState>
  deleteCollection(collectionId: string): Promise<LibraryState>

  /* ---------- Partidas, mods y capturas de Eden ---------- */
  gameExtras(titleId: string): Promise<GameExtras>
  backupSave(titleId: string): Promise<{ ok: boolean; error?: string; extras: GameExtras }>
  restoreSave(titleId: string, backupId: string): Promise<{ ok: boolean; error?: string; extras: GameExtras }>
  deleteBackup(titleId: string, backupId: string): Promise<GameExtras>
  setModEnabled(titleId: string, name: string, enabled: boolean): Promise<{ ok: boolean; error?: string; extras: GameExtras }>
  /** Abre en el Explorador la carpeta de mods (la crea si falta) o la de copias. */
  openGameFolder(titleId: string, which: 'mods' | 'backups' | 'shots'): Promise<void>

  /* ---------- Nombre y portada a mano ---------- */
  setCustomName(titleId: string, name: string | null): Promise<LibraryState>
  /** from: 'file' abre un diálogo; 'shot:<fichero>' usa una captura de Eden; null quita la portada propia. */
  setCustomCover(titleId: string, from: string | null): Promise<LibraryState>

  playStats(): Promise<PlayStats>
  /** Partidas de un juego desde Okio. */
  gamePlayStats(titleId: string): Promise<GamePlayStats>
  /** Cambia el estado del diario (null lo quita) o la nota ('' la borra). */
  setJournal(titleId: string, patch: { status?: GameStatus | null; note?: string | null }): Promise<LibraryState>
  setScreensaver(on: boolean): Promise<AppSettings>
  setAutoBackup(on: boolean): Promise<AppSettings>
  /** Suspende, reinicia o apaga el PC. */
  power(action: PowerAction): Promise<string | null>

  /** Okio se abrió con --stream desde Moonlight. */
  isStreamMode(): Promise<boolean>
  /** Sale del modo móvil y vuelve a la ventana normal. */
  exitStreamMode(): Promise<void>
  onStreamMode(cb: (on: boolean) => void): () => void
}
