import { t } from '../shared/i18n.ts'
import { spawn } from 'node:child_process'
import { createWriteStream, existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { connect } from 'node:net'
import { networkInterfaces } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { SunshineStatus } from '../shared/types.ts'
import {
  compareSunshineVersions,
  lanAddresses,
  mergeOkioApp,
  okioEntryState,
  pickSunshineMsi,
  pickVigemInstaller,
  SUNSHINE_PANEL_URL,
  SUNSHINE_PORT,
  SUNSHINE_RELEASES_API,
  VIGEM_RELEASES_API,
  type SunshineApp,
  type SunshineRelease
} from './streaming.ts'

/** En Windows el programa se instala por defecto aquí. */
function defaultDir(): string {
  return join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Sunshine')
}

function localDir(): string {
  return join(process.env.LOCALAPPDATA ?? join(process.env.USERPROFILE ?? '.', 'AppData', 'Local'), 'Okio', 'sunshine')
}

let latest: SunshineRelease | null = null
let checkError: string | undefined
let downloading: { received: number; total: number } | null = null
let installError: string | undefined
/** Se ha reescrito apps.json con Sunshine abierto: hay que reiniciarlo para que lo lea. */
let restartPending = false
let vigemCache: { at: number; value: boolean } | null = null
let vigemDownloading: { received: number; total: number } | null = null
let vigemInstalling = false
let vigemAttempt: Promise<void> | null = null
let vigemError: string | undefined

interface Install {
  dir: string
  exe: string
  version: string | null
}

function regQuery(key: string, extra: string[] = []): Promise<string> {
  return new Promise((resolve) => {
    let out = ''
    const p = spawn('reg.exe', ['query', key, ...extra], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    p.stdout.on('data', (d) => (out += String(d)))
    p.on('error', () => resolve(''))
    p.on('close', () => resolve(out))
  })
}

/** Claves de la salida de «reg query /s /f»: las líneas que empiezan por HKEY_. */
function uninstallKeys(output: string): string[] {
  return output.split(/\r?\n/).filter((l) => /^HKEY_/i.test(l)).map((l) => l.trim().replace(/^HKEY_LOCAL_MACHINE/i, 'HKLM'))
}

function regValue(output: string, name: string): string | null {
  const re = new RegExp(`^\\s*${name}\\s+REG_(?:SZ|EXPAND_SZ)\\s+(.+)$`, 'im')
  const m = re.exec(output)
  return m ? m[1].trim() : null
}

async function findInstall(): Promise<Install | null> {
  const roots = [
    'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
  ]
  // El instalador antiguo usa la clave «Sunshine»; el MSI actual, un GUID con DisplayName «Sunshine».
  const keys = roots.map((r) => `${r}\\Sunshine`)
  for (const root of roots) {
    const found = await regQuery(root, ['/s', '/f', 'Sunshine', '/d', '/e'])
    keys.push(...uninstallKeys(found))
  }
  let installLocation: string | null = null
  let displayVersion: string | null = null
  for (const key of keys) {
    const out = await regQuery(key)
    if (!out) continue
    installLocation ??= regValue(out, 'InstallLocation')
    displayVersion ??= regValue(out, 'DisplayVersion')
  }
  const dirs = [installLocation, defaultDir()].filter((d): d is string => !!d)
  for (const dir of dirs) {
    const exe = join(dir, 'sunshine.exe')
    if (existsSync(exe)) return { dir, exe, version: displayVersion }
  }
  return null
}

/** Ruta de apps.json: primero la del Sunshine instalado, luego la de por defecto. */
async function findConfigPath(install: Install | null): Promise<string | null> {
  const files = [...(install ? [join(install.dir, 'config', 'apps.json')] : []), join(defaultDir(), 'config', 'apps.json')]
  for (const f of files) if (existsSync(f)) return f
  for (const f of files) if (existsSync(dirname(f))) return f
  return null
}

/** Sunshine escucha en localhost:47990 cuando está en marcha. */
export function isSunshineActive(): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port: SUNSHINE_PORT })
    const done = (ok: boolean) => {
      socket.removeAllListeners()
      socket.destroy()
      resolve(ok)
    }
    socket.setTimeout(700, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })
}

async function readEntryState(configPath: string | null, expectedCmd?: string): Promise<{ registered: boolean | null; current: boolean }> {
  if (!configPath) return { registered: null, current: false }
  let text: string
  try {
    text = await readFile(configPath, 'utf8')
  } catch {
    return { registered: null, current: false }
  }
  const state = okioEntryState(text, expectedCmd)
  if (state === 'unknown') return { registered: null, current: false }
  return { registered: state !== 'missing', current: state === 'current' }
}

/** ViGEmBus es el driver que convierte los controles de Moonlight (incluidos los táctiles) en un mando en el PC. */
export async function vigemInstalled(): Promise<boolean> {
  const now = Date.now()
  if (vigemCache && now - vigemCache.at < 20_000) return vigemCache.value
  const out = await regQuery('HKLM\\SYSTEM\\CurrentControlSet\\Services\\ViGEmBus')
  const value = /ViGEmBus/i.test(out)
  vigemCache = { at: now, value }
  return value
}

export async function sunshineStatus(expectedCmd?: string): Promise<SunshineStatus> {
  const [install, active, vigem] = await Promise.all([findInstall(), isSunshineActive(), vigemInstalled()])
  if (!active) restartPending = false
  const configPath = await findConfigPath(install)
  const entry = await readEntryState(configPath, expectedCmd)
  return {
    installed: !!install,
    exe: install?.exe ?? null,
    version: install?.version ?? null,
    active,
    latest: latest?.version ?? null,
    updateAvailable: !!install?.version && !!latest && compareSunshineVersions(latest.version, install.version) > 0,
    checkError,
    downloading,
    installError,
    configPath,
    appRegistered: entry.registered,
    appCurrent: entry.current,
    restartHint: restartPending && active,
    vigem,
    vigemDownloading,
    vigemInstalling,
    vigemError,
    panelUrl: SUNSHINE_PANEL_URL,
    lanIps: lanAddresses(networkInterfaces())
  }
}

export async function checkSunshine(): Promise<void> {
  try {
    const res = await fetch(SUNSHINE_RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Okio' },
      signal: AbortSignal.timeout(15_000)
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    latest = pickSunshineMsi(await res.json())
    checkError = latest ? undefined : t('No hay instalador para Windows en la última versión')
  } catch (err) {
    checkError = t('No se pudo consultar: {0}', String(err).replace(/^Error: /, ''))
  }
}

/**
 * Escribe (o actualiza) la entrada "Okio" en apps.json. Antes guarda una copia
 * apps.json.okio.bak. Si no hay permisos, pide UAC para escribirla.
 */
export async function syncOkioApp(entry: SunshineApp): Promise<{ ok: boolean; error?: string; path?: string; changed?: boolean }> {
  const install = await findInstall()
  const configPath = await findConfigPath(install)
  if (!configPath) {
    return { ok: false, error: t('No se encuentra la carpeta de configuración de Sunshine. Instálalo o ábrelo una vez.') }
  }
  let existing: string | null = null
  try {
    existing = await readFile(configPath, 'utf8')
  } catch {
    existing = null
  }
  const merged = mergeOkioApp(existing, entry)
  if (!merged.ok) return { ok: false, error: merged.error, path: configPath }
  if (!merged.changed) return { ok: true, path: configPath, changed: false }
  try {
    if (existing != null) {
      const bak = `${configPath}.okio.bak`
      if (!existsSync(bak)) await copyFile(configPath, bak)
    }
    await writeAtomic(configPath, merged.text)
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code
    if (code === 'EACCES' || code === 'EPERM') {
      const ok = await writeElevated(configPath, merged.text)
      if (!ok) return { ok: false, error: t('Sin permisos para escribir en la carpeta de Sunshine'), path: configPath }
    } else {
      return { ok: false, error: String(err).replace(/^Error: /, ''), path: configPath }
    }
  }
  if (await isSunshineActive()) restartPending = true
  return { ok: true, path: configPath, changed: true }
}

async function writeAtomic(dest: string, text: string): Promise<void> {
  const tmp = `${dest}.okio.tmp`
  await writeFile(tmp, text, 'utf8')
  await rename(tmp, dest)
}

/**
 * Plan B para Program Files: escribe el contenido en un temporal y pide permiso
 * (UAC visible) a PowerShell para copiarlo encima de apps.json.
 */
async function writeElevated(dest: string, text: string): Promise<boolean> {
  try {
    const dir = localDir()
    await mkdir(dir, { recursive: true })
    const stage = join(dir, 'apps.json')
    await writeFile(stage, text, 'utf8')
    const q = (s: string) => s.replace(/'/g, "''")
    const inner = `Copy-Item -LiteralPath '${q(stage)}' -Destination '${q(dest)}' -Force`
    const script = `$p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList @('-NoProfile','-Command', '${q(inner)}'); exit $p.ExitCode`
    return await new Promise((resolve) => {
      const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, stdio: 'ignore' })
      p.on('error', () => resolve(false))
      p.on('close', (code) => resolve(code === 0))
    })
  } catch {
    return false
  }
}

/** Descarga un fichero con progreso y lo renombra al terminar (el .part evita copias a medias). */
async function downloadFile(
  url: string,
  file: string,
  onProgress: (p: { received: number; total: number }) => void
): Promise<void> {
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000) })
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
  const total = Number(res.headers.get('content-length')) || 0
  let received = 0
  let last = 0
  const body = Readable.fromWeb(res.body as never)
  body.on('data', (chunk: Buffer) => {
    received += chunk.length
    if (Date.now() - last > 250) {
      last = Date.now()
      onProgress({ received, total })
    }
  })
  const part = `${file}.part`
  await pipeline(body, createWriteStream(part))
  if (total && received !== total) throw new Error(t('Descarga incompleta'))
  await rename(part, file)
}

/**
 * Ejecuta un instalador con permisos de administrador (UAC visible) y espera a que termine.
 * Devuelve el código de salida, o -1 si se cancela el aviso de Windows o falla PowerShell.
 */
function runElevated(exe: string, args: string[]): Promise<number> {
  const q = (s: string) => s.replace(/'/g, "''")
  const list = args.map((a) => `'${q(a)}'`).join(',')
  const script = `$p = Start-Process -FilePath '${q(exe)}' -ArgumentList @(${list}) -Verb RunAs -Wait -PassThru; exit $p.ExitCode`
  return new Promise((resolve) => {
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, stdio: 'ignore' })
    p.on('error', () => resolve(-1))
    p.on('close', (code) => resolve(code ?? -1))
  })
}

/**
 * Instala ViGEmBus en silencio (UAC visible) si falta. Es el driver que convierte los mandos
 * de Moonlight, incluidos los controles en pantalla, en un gamepad para Sunshine.
 */
export async function installVigem(onProgress?: () => void): Promise<void> {
  if (vigemAttempt) return vigemAttempt
  vigemAttempt = (async () => {
    if (await vigemInstalled()) return
    vigemError = undefined
    const dir = localDir()
    try {
      const res = await fetch(VIGEM_RELEASES_API, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Okio' },
        signal: AbortSignal.timeout(15_000)
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const rel = pickVigemInstaller(await res.json())
      if (!rel) throw new Error(t('No hay instalador de ViGEmBus en la última versión'))
      await mkdir(dir, { recursive: true })
      const file = join(dir, rel.fileName)
      if (!existsSync(file)) {
        vigemDownloading = { received: 0, total: 0 }
        onProgress?.()
        await downloadFile(rel.url, file, (p) => {
          vigemDownloading = p
          onProgress?.()
        })
      }
      vigemDownloading = null
      vigemInstalling = true
      onProgress?.()
      const code = await runElevated(file, ['/quiet', '/norestart'])
      vigemInstalling = false
      vigemCache = null
      if (code !== 0 && code !== 3010) {
        vigemError =
          code === -1
            ? t('Instalación de ViGEmBus cancelada o sin permisos de administrador')
            : t('El instalador de ViGEmBus terminó con código {0}', code)
      }
      onProgress?.()
    } catch (err) {
      vigemDownloading = null
      vigemInstalling = false
      vigemError = t('No se pudo instalar ViGEmBus: {0}', String(err).replace(/^Error: /, ''))
      onProgress?.()
    }
  })()
  try {
    await vigemAttempt
  } finally {
    vigemAttempt = null
  }
}

/**
 * Descarga el MSI de Sunshine, lo abre con su asistente (UAC visible) y, al terminar,
 * instala ViGEmBus automáticamente si falta. Si ya estaba descargado, lo reutiliza.
 */
export async function installSunshine(onProgress?: () => void): Promise<void> {
  if (downloading) return
  if (!latest) await checkSunshine()
  const rel = latest
  if (!rel) {
    installError = checkError ?? t('No se encontró ninguna versión de Sunshine')
    return
  }
  installError = undefined
  const dir = localDir()
  const file = join(dir, rel.fileName)
  try {
    await mkdir(dir, { recursive: true })
    if (!existsSync(file)) {
      downloading = { received: 0, total: 0 }
      onProgress?.()
      await downloadFile(rel.url, file, (p) => {
        downloading = p
        onProgress?.()
      })
    }
    downloading = null
    onProgress?.()
    const msiexec = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'msiexec.exe')
    const code = await runElevated(msiexec, ['/i', file])
    if (code === 0 || code === 3010) {
      await installVigem(onProgress)
    } else {
      installError =
        code === -1
          ? t('Instalación de Sunshine cancelada o sin permisos de administrador')
          : t('El instalador de Sunshine terminó con código {0}', code)
    }
    onProgress?.()
  } catch (err) {
    downloading = null
    installError = t('No se pudo instalar: {0}', String(err).replace(/^Error: /, ''))
    onProgress?.()
  }
}
