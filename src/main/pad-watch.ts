import { spawn, type ChildProcess } from 'node:child_process'

/**
 * Lector del combo del mando con el juego delante. Chromium no da el mando a una ventana sin foco,
 * así que mientras hay un juego abierto lo lee un proceso aparte: XInput (Xbox y compatibles) y la
 * API de joystick de Windows para el resto (Switch Pro, DualShock…). Solo lee; el juego no lo nota.
 */

/** Máscaras de XInput por botón estándar; los gatillos (6 y 7) son analógicos y van aparte. */
const XINPUT_MASK: Record<number, number> = { 4: 0x0100, 5: 0x0200, 8: 0x0020, 9: 0x0010, 10: 0x0040, 11: 0x0080 }

export function xinputMask(buttons: readonly number[]): number {
  return buttons.reduce((m, b) => m | (XINPUT_MASK[b] ?? 0), 0)
}

/** En los mandos que no son de Xbox, los botones 4 a 11 van en el mismo orden que en el navegador. */
export function joyMask(buttons: readonly number[]): number {
  return buttons.reduce((m, b) => m | (1 << b), 0)
}

export const FIRED = 'COMBO'

export function watchScript(buttons: readonly [number, number], holdMs: number, parentPid: number): string {
  const src = [
    'using System; using System.Diagnostics; using System.Runtime.InteropServices; using System.Threading;',
    'public static class OkioPad {',
    '  [StructLayout(LayoutKind.Sequential)] struct XS { public uint n; public ushort b; public byte lt, rt; public short lx, ly, rx, ry; }',
    '  [StructLayout(LayoutKind.Sequential)] struct JI { public int size, flags, x, y, z, r, u, v, buttons, number, pov, r1, r2; }',
    '  [DllImport("xinput1_4.dll")] static extern uint XInputGetState(uint i, out XS s);',
    '  [DllImport("winmm.dll")] static extern int joyGetPosEx(int id, ref JI i);',
    // JOYCAPSW empieza por wMid y wPid (fabricante y producto); basta con un bloque del tamaño justo.
    '  [DllImport("winmm.dll", CharSet = CharSet.Unicode)] static extern int joyGetDevCapsW(IntPtr id, byte[] caps, int size);',
    '  const int CAPS = 728;',
    '  public static void Run(int xmask, bool lt, bool rt, int jmask, int hold, int parent) {',
    '    Process p; try { p = Process.GetProcessById(parent); } catch { return; }',
    '    int[] since = new int[20]; bool[] down = new bool[20], fired = new bool[20], on = new bool[20], skip = new bool[20];',
    '    for (int n = 0; ; n++) {',
    '      if (n % 25 == 0 && p.HasExited) return;',
    '      for (int i = 0; i < 20; i++) {',
    // Preguntar por un mando que no está es lento: los huecos vacíos solo se miran cada 2 s.
    '        if (!on[i] && n % 50 != 0) continue;',
    '        bool was = on[i], hit = false;',
    '        if (i < 4) {',
    '          XS s; on[i] = XInputGetState((uint)i, out s) == 0;',
    '          hit = on[i] && (s.b & xmask) == xmask && (!lt || s.lt > 128) && (!rt || s.rt > 128);',
    '        } else {',
    '          JI j = new JI(); j.size = Marshal.SizeOf(typeof(JI)); j.flags = 0x80;',
    '          on[i] = joyGetPosEx(i - 4, ref j) == 0;',
    '          if (on[i] && !was) {',
    '            byte[] c = new byte[CAPS];',
    // Los de Xbox (045E) ya van por XInput, y aquí tienen otro orden de botones.
    '            skip[i] = joyGetDevCapsW(new IntPtr(i - 4), c, CAPS) != 0 || BitConverter.ToUInt16(c, 0) == 0x045E;',
    '          }',
    '          hit = on[i] && !skip[i] && (j.buttons & jmask) == jmask;',
    '        }',
    '        int now = Environment.TickCount;',
    '        if (!hit) { down[i] = false; fired[i] = false; continue; }',
    '        if (!down[i]) { down[i] = true; since[i] = now; }',
    `        if (!fired[i] && now - since[i] >= hold) { fired[i] = true; Console.Out.WriteLine("${FIRED}"); Console.Out.Flush(); }`,
    '      }',
    '      Thread.Sleep(40);',
    '    }',
    '  }',
    '}'
  ].join('\n')
  const ps = (b: boolean) => (b ? '$true' : '$false')
  const args = [xinputMask(buttons), ps(buttons.includes(6)), ps(buttons.includes(7)), joyMask(buttons), Math.round(holdMs), Math.round(parentPid)]
  return `Add-Type -TypeDefinition @'\n${src}\n'@\n[OkioPad]::Run(${args.join(', ')})`
}

/** Arranca el lector; llama a onCombo cada vez que se mantiene el combo. Devuelve cómo pararlo. */
export function startPadWatch(buttons: readonly [number, number], holdMs: number, onCombo: () => void): () => void {
  let child: ChildProcess | null = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', watchScript(buttons, holdMs, process.pid)],
    { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }
  )
  child.on('error', () => {
    child = null
  })
  child.stdout?.setEncoding('utf8')
  child.stdout?.on('data', (s: string) => {
    if (child && s.includes(FIRED)) onCombo()
  })
  return () => {
    const c = child
    child = null
    c?.kill()
  }
}
