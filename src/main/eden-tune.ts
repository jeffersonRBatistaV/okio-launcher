import { execFile } from 'node:child_process'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import { EDEN_DEFAULTS, type Gpu, type TuneKey, type TuneRow, type TuneValues } from '../shared/eden-tune.ts'
import { compareVersions } from './eden-update.ts'

/**
 * Lee y escribe en qt-config.ini los ajustes de la configuración recomendada. Eden guarda cada uno en
 * dos líneas (`clave\default=` y `clave=`) y si `\default` es true o falta usa el valor de fábrica.
 * Eden reescribe el fichero al cerrarse: solo se toca con Eden cerrado.
 */

const SECTION: Record<TuneKey, string> = {
  resolution_setup: 'Renderer',
  use_docked_mode: 'System',
  scaling_filter: 'Renderer',
  gpu_accuracy: 'Renderer',
  use_asynchronous_shaders: 'Renderer',
  use_vsync: 'Renderer'
}
export const TUNE_KEYS = Object.keys(SECTION) as TuneKey[]

/** Líneas tal como estaban en el fichero; null si no existían. */
interface RawValue {
  value: string | null
  isDefault: string | null
}

/** Lo necesario para deshacer: cómo estaba cada ajuste y qué puso Okio. */
export interface TuneUndo {
  path: string
  values: Partial<Record<TuneKey, { before: RawValue; written: string }>>
}

/** Primera y última línea (excluida) de una sección, sin la cabecera. */
function sectionRange(lines: string[], name: string): [number, number] | null {
  const start = lines.findIndex((l) => l.replace(/^\uFEFF/, '').trim() === `[${name}]`)
  if (start < 0) return null
  let end = start + 1
  while (end < lines.length && !/^\s*\[.+\]\s*$/.test(lines[end])) end++
  return [start + 1, end]
}

function readLine(lines: string[], section: string, key: string): string | null {
  const range = sectionRange(lines, section)
  if (!range) return null
  for (let i = range[0]; i < range[1]; i++) if (lines[i].startsWith(`${key}=`)) return lines[i].slice(key.length + 1).trim()
  return null
}

/** Pone, cambia o (con null) quita una línea de una sección. */
function setLine(lines: string[], section: string, key: string, value: string | null): void {
  let range = sectionRange(lines, section)
  if (!range) {
    if (value === null) return
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
    if (lines.length) lines.push('')
    lines.push(`[${section}]`, '')
    range = [lines.length - 1, lines.length]
  }
  for (let i = range[0]; i < range[1]; i++) {
    if (!lines[i].startsWith(`${key}=`)) continue
    if (value === null) lines.splice(i, 1)
    else lines[i] = `${key}=${value}`
    return
  }
  if (value === null) return
  let at = range[1]
  while (at > range[0] && !lines[at - 1].trim()) at--
  lines.splice(at, 0, `${key}=${value}`)
}

function split(ini: string): { lines: string[]; eol: string } {
  return { lines: ini ? ini.split(/\r?\n/) : [], eol: ini.includes('\r\n') || !ini ? '\r\n' : '\n' }
}

function readRaw(lines: string[], key: TuneKey): RawValue {
  return { value: readLine(lines, SECTION[key], key), isDefault: readLine(lines, SECTION[key], `${key}\\default`) }
}

/** El valor que usa Eden de verdad. */
function effective(raw: RawValue, key: TuneKey): string {
  return raw.isDefault === 'false' && raw.value !== null ? raw.value : EDEN_DEFAULTS[key]
}

export function readTune(ini: string): TuneValues {
  const { lines } = split(ini)
  return Object.fromEntries(TUNE_KEYS.map((k) => [k, effective(readRaw(lines, k), k)])) as TuneValues
}

/** Índice de la gráfica elegida en Eden. */
export function readVulkanDevice(ini: string): number {
  const { lines } = split(ini)
  if (readLine(lines, 'Renderer', 'vulkan_device\\default') !== 'false') return 0
  return Number(readLine(lines, 'Renderer', 'vulkan_device')) || 0
}

/**
 * Los valores son números de enums de Eden, que en la v0.0.3 eran otros. Con fichero, se exige un
 * ajuste que existe desde la v0.0.4 y que los valores de fábrica sean los que conocemos; sin
 * fichero (Eden recién instalado), manda la versión.
 */
export function isKnownFormat(ini: string, version: string | null): boolean {
  if (version && compareVersions(version, 'v0.0.4') < 0) return false
  const { lines } = split(ini)
  if (!sectionRange(lines, 'Renderer')) return !!version
  if (readLine(lines, 'Renderer', 'vertex_input_dynamic_state') === null) return false
  return TUNE_KEYS.every((k) => {
    const raw = readRaw(lines, k)
    return raw.isDefault !== 'true' || raw.value === null || raw.value === EDEN_DEFAULTS[k]
  })
}

export function tuneRows(ini: string, target: TuneValues): TuneRow[] {
  const now = readTune(ini)
  return TUNE_KEYS.filter((k) => now[k] !== target[k]).map((k) => ({ key: k, from: now[k], to: target[k] }))
}

/** Escribe la receta y devuelve lo necesario para deshacerla; el resto del fichero no cambia. */
export function applyTune(ini: string, target: TuneValues, path: string, previous: TuneUndo | null): { text: string; undo: TuneUndo } {
  const { lines, eol } = split(ini)
  const undo: TuneUndo = { path, values: previous?.path === path ? { ...previous.values } : {} }
  for (const { key, to } of tuneRows(ini, target)) {
    const raw = readRaw(lines, key)
    const old = undo.values[key]
    // Si lo que hay lo puso Okio la vez anterior, se deshace hasta lo que había antes de eso.
    undo.values[key] = { before: old && effective(raw, key) === old.written ? old.before : raw, written: to }
    setLine(lines, SECTION[key], `${key}\\default`, String(to === EDEN_DEFAULTS[key]))
    setLine(lines, SECTION[key], key, to)
  }
  return { text: lines.join(eol), undo }
}

/** Devuelve cada ajuste a como estaba, salvo los que se cambiaron a mano después. */
export function undoTune(ini: string, undo: TuneUndo): string {
  const { lines, eol } = split(ini)
  for (const key of TUNE_KEYS) {
    const u = undo.values[key]
    if (!u || effective(readRaw(lines, key), key) !== u.written) continue
    setLine(lines, SECTION[key], `${key}\\default`, u.before.isDefault)
    setLine(lines, SECTION[key], key, u.before.value)
  }
  return lines.join(eol)
}

/** Escritura atómica: un corte a medias no deja a Eden sin configuración. */
export async function writeIni(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const tmp = `${path}.okio.tmp`
  await writeFile(tmp, text, 'utf8')
  await rename(tmp, path)
}

/** ¿Hay un Eden abierto, aunque no lo haya abierto Okio? */
export function isExeRunning(exe: string): Promise<boolean> {
  const name = basename(exe)
  return new Promise((resolve) => {
    execFile('tasklist.exe', ['/FI', `IMAGENAME eq ${name}`, '/NH', '/FO', 'CSV'], { windowsHide: true, timeout: 10_000 }, (err, out) =>
      resolve(!err && out.toLowerCase().includes(`"${name.toLowerCase()}"`))
    )
  })
}

// AdapterRAM se queda en 4 GB; la memoria real está en el registro del controlador.
const GPU_SCRIPT = `
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$mem = @{}
Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}' -ErrorAction SilentlyContinue | ForEach-Object {
  $p = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue
  $v = $p.'HardwareInformation.qwMemorySize'
  if ($p.DriverDesc -and $v -is [ValueType]) { $mem[$p.DriverDesc] = [long]$v }
}
$list = @(Get-CimInstance Win32_VideoController | Where-Object { $_.ConfigManagerErrorCode -eq 0 } | ForEach-Object {
  $v = $mem[$_.Name]
  if (-not $v) { $v = $_.AdapterRAM }
  @{ name = [string]$_.Name; vram = $v }
})
ConvertTo-Json -Compress -InputObject $list
`

export function parseGpus(json: string): Gpu[] {
  try {
    const list: unknown = JSON.parse(json)
    if (!Array.isArray(list)) return []
    return list
      .filter((g) => typeof g?.name === 'string' && g.name.trim())
      .map((g) => ({ name: g.name.trim(), vram: typeof g.vram === 'number' && g.vram > 0 ? g.vram : null }))
  } catch {
    return []
  }
}

export function detectGpus(): Promise<Gpu[]> {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', GPU_SCRIPT], { windowsHide: true, timeout: 20_000 }, (err, out) =>
      resolve(err ? [] : parseGpus(out))
    )
  })
}
