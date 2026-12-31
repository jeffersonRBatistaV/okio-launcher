import { spawn, type ChildProcess } from 'node:child_process'

/**
 * Saber cuándo el juego ya se ve, con cualquier emulador de Switch: se mira la ventana del proceso
 * lanzado con UI Automation (Qt y Avalonia la exponen) y no nada propio de un emulador concreto.
 * - Pantalla de carga: una barra de progreso visible (yuzu y derivados, Ryujinx). Cuando aparece
 *   y luego se va, el juego ya está pintando.
 * - Contador de FPS por encima de 0 sin barra visible: para los que no enseñan barra.
 * - Una segunda ventana del emulador (un error, una pregunta) también suelta: no se tapa un aviso.
 * - Si no hay ninguna señal, quien llama pone un tiempo máximo.
 */

export interface ReadySample {
  /** Hay una barra de progreso visible en alguna ventana del emulador. */
  bar: boolean
  /** Textos visibles que hablan de FPS (la barra de estado). */
  fps: string[]
  /** Ventanas de primer nivel visibles del emulador. */
  windows: number
}

export interface ReadyState {
  /** Ya se vio la pantalla de carga. */
  seenBar: boolean
}

/** Los FPS que dice un texto como «Game: 30 FPS», «FPS: 59.9» o «60 fps»; null si no los dice. */
export function fpsOf(text: string): number | null {
  const m = /(\d+(?:[.,]\d+)?)\s*fps\b/i.exec(text) ?? /\bfps\s*[:=]?\s*(\d+(?:[.,]\d+)?)/i.exec(text)
  if (!m) return null
  const n = Number(m[1].replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** Mira una muestra: devuelve si el juego ya se ve y actualiza el estado. */
export function stepReady(state: ReadyState, s: ReadySample): boolean {
  if (s.windows > 1) return true
  if (s.bar) {
    state.seenBar = true
    return false
  }
  if (state.seenBar) return true
  return s.fps.some((t) => (fpsOf(t) ?? 0) > 0)
}

/** Una línea del lector: JSON con bar, fps y windows; null si no se entiende. */
export function parseSample(line: string): ReadySample | null {
  try {
    const v = JSON.parse(line) as unknown
    if (!v || typeof v !== 'object') return null
    const o = v as { bar?: unknown; fps?: unknown; windows?: unknown }
    const fps = Array.isArray(o.fps) ? o.fps.filter((x): x is string => typeof x === 'string') : typeof o.fps === 'string' ? [o.fps] : []
    const windows = typeof o.windows === 'number' && Number.isFinite(o.windows) ? o.windows : 0
    return { bar: o.bar === true, fps, windows }
  } catch {
    return null
  }
}

/** Guion de PowerShell que, cada 700 ms, saca una muestra de las ventanas del proceso pid. */
export function readyScript(pid: number, parentPid: number): string {
  return [
    'Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes',
    '$A = [System.Windows.Automation.AutomationElement]',
    '$T = [System.Windows.Automation.ControlType]',
    `$target = ${Math.trunc(pid)}; $parent = ${Math.trunc(parentPid)}`,
    '$byPid = New-Object System.Windows.Automation.PropertyCondition($A::ProcessIdProperty, $target)',
    '$want = New-Object System.Windows.Automation.OrCondition(',
    '  (New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, $T::ProgressBar)),',
    '  (New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, $T::Text)))',
    'while ($true) {',
    '  if (-not (Get-Process -Id $target -ErrorAction SilentlyContinue)) { break }',
    '  if (-not (Get-Process -Id $parent -ErrorAction SilentlyContinue)) { break }',
    '  $bar = $false; $fps = @()',
    '  try {',
    '    foreach ($w in $A::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, $byPid)) {',
    '      foreach ($e in $w.FindAll([System.Windows.Automation.TreeScope]::Descendants, $want)) {',
    '        $c = $e.Current',
    '        if ($c.IsOffscreen) { continue }',
    '        if ($c.ControlType -eq $T::ProgressBar) { $bar = $true }',
    "        elseif ($c.Name -match 'fps') { $fps += $c.Name }",
    '      }',
    '    }',
    '    [Console]::Out.WriteLine((@{ bar = $bar; fps = @($fps); windows = $wins.Count } | ConvertTo-Json -Compress))',
    '    [Console]::Out.Flush()',
    '  } catch {}',
    '  Start-Sleep -Milliseconds 700',
    '}'
  ].join('\n')
}

export interface ReadyWatch {
  /** Se cumple con 'ready' (señal), 'timeout' o 'stopped' (se paró antes o el lector falló). */
  done: Promise<'ready' | 'timeout' | 'stopped'>
  stop(): void
}

/** Vigila el emulador lanzado (pid) hasta que el juego se ve o pasa timeoutMs. */
export function watchGameReady(pid: number, timeoutMs: number): ReadyWatch {
  let finish: (r: 'ready' | 'timeout' | 'stopped') => void = () => {}
  const done = new Promise<'ready' | 'timeout' | 'stopped'>((r) => (finish = r))
  let child: ChildProcess | null = null
  let over = false
  const end = (r: 'ready' | 'timeout' | 'stopped'): void => {
    if (over) return
    over = true
    clearTimeout(timer)
    const c = child
    child = null
    c?.kill()
    finish(r)
  }
  const timer = setTimeout(() => end('timeout'), timeoutMs)
  const state: ReadyState = { seenBar: false }
  child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', readyScript(pid, process.pid)], {
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true
  })
  // Sin lector no hay señal: se espera al tiempo máximo, que es lo seguro.
  child.on('error', () => {
    child = null
  })
  let buf = ''
  child.stdout?.setEncoding('utf8')
  child.stdout?.on('data', (s: string) => {
    buf += s
    let i: number
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      const sample = line ? parseSample(line) : null
      if (sample && stepReady(state, sample)) return end('ready')
    }
  })
  return { done, stop: () => end('stopped') }
}
