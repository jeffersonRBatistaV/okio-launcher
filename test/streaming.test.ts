import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildOkioApp,
  compareSunshineVersions,
  isStreamArg,
  lanAddresses,
  mergeOkioApp,
  OKIO_APP_NAME,
  okioEntryState,
  parseSunshineVersion,
  pickSunshineMsi,
  pickVigemInstaller,
  quoteArg,
  SUNSHINE_PORT
} from '../src/main/streaming.ts'

test('isStreamArg: solo --stream activa el modo móvil', () => {
  assert.equal(isStreamArg(['electron.exe', 'app', '--stream']), true)
  assert.equal(isStreamArg(['okio.exe']), false)
  assert.equal(isStreamArg(['okio.exe', '--stream=1']), false)
})

test('quoteArg: argumentos sin espacios pasan tal cual y los que los tienen van entre comillas', () => {
  assert.equal(quoteArg('C:\\Okio\\Okio.exe'), 'C:\\Okio\\Okio.exe')
  assert.equal(quoteArg('C:\\Program Files\\Okio\\Okio.exe'), '"C:\\Program Files\\Okio\\Okio.exe"')
  assert.equal(quoteArg(''), '""')
  assert.equal(quoteArg('a"b'), '"a\\"b"')
  assert.equal(quoteArg('C:\\dir con espacio\\'), '"C:\\dir con espacio\\\\"')
})

test('buildOkioApp: empaquetado abre Okio.exe --stream; en desarrollo electron.exe <app> --stream', () => {
  const packed = buildOkioApp({
    exe: 'C:\\Program Files\\Okio\\Okio.exe',
    appPath: 'C:\\Program Files\\Okio\\resources\\app.asar',
    packaged: true,
    imagePath: 'C:\\Program Files\\Okio\\resources\\icon.png'
  })
  assert.equal(packed.name, OKIO_APP_NAME)
  assert.equal(packed.cmd, '"C:\\Program Files\\Okio\\Okio.exe" --stream')
  assert.equal(packed['working-dir'], 'C:\\Program Files\\Okio')
  assert.equal(packed['image-path'], 'C:\\Program Files\\Okio\\resources\\icon.png')
  assert.equal(packed.detached, true)
  assert.equal(packed['auto-detach'], true)
  assert.equal(packed.elevated, false)
  assert.deepEqual(packed['prep-cmd'], [])

  const dev = buildOkioApp({
    exe: 'C:\\proj\\node_modules\\electron\\dist\\electron.exe',
    appPath: 'C:\\proj\\okio',
    packaged: false,
    imagePath: 'C:\\proj\\okio\\resources\\icon.png'
  })
  assert.equal(dev.cmd, 'C:\\proj\\node_modules\\electron\\dist\\electron.exe C:\\proj\\okio --stream')
  assert.equal(dev['working-dir'], 'C:\\proj\\okio')
})

test('mergeOkioApp: añade la entrada Okio conservando apps, env y otras claves', () => {
  const entry = buildOkioApp({ exe: 'C:\\Okio\\Okio.exe', appPath: 'C:\\Okio', packaged: true, imagePath: 'C:\\Okio\\icon.png' })
  const existing = JSON.stringify({ env: { PATH: 'x' }, apps: [{ name: 'Escritorio', cmd: 'explorer.exe' }], extra: 1 })
  const res = mergeOkioApp(existing, entry)
  assert.equal(res.ok, true)
  if (!res.ok) return
  assert.equal(res.changed, true)
  const parsed = JSON.parse(res.text)
  assert.deepEqual(parsed.env, { PATH: 'x' })
  assert.equal(parsed.extra, 1)
  assert.equal(parsed.apps.length, 2)
  assert.equal(parsed.apps[0].name, 'Escritorio')
  assert.deepEqual(parsed.apps[1], entry)
})

test('mergeOkioApp: sustituye solo la entrada Okio y no duplica si ya está igual', () => {
  const entry = buildOkioApp({ exe: 'C:\\Okio\\Okio.exe', appPath: 'C:\\Okio', packaged: true, imagePath: 'C:\\Okio\\icon.png' })
  const old = JSON.stringify({ env: {}, apps: [{ name: 'Okio', cmd: 'viejo.exe' }, { name: 'Otra', cmd: 'y.exe' }] })
  const first = mergeOkioApp(old, entry)
  assert.equal(first.ok, true)
  if (!first.ok) return
  const parsed = JSON.parse(first.text)
  assert.equal(parsed.apps.length, 2)
  assert.equal(parsed.apps[0].name, 'Okio')
  assert.equal(parsed.apps[0].cmd, entry.cmd)
  assert.equal(parsed.apps[1].name, 'Otra')

  const again = mergeOkioApp(first.text, entry)
  assert.equal(again.ok, true)
  if (!again.ok) return
  assert.equal(again.changed, false)
  assert.equal(again.text, first.text)
})

test('mergeOkioApp: sin archivo previo crea uno válido con env y apps', () => {
  const entry = buildOkioApp({ exe: 'C:\\Okio\\Okio.exe', appPath: 'C:\\Okio', packaged: true, imagePath: 'C:\\Okio\\icon.png' })
  for (const empty of [null, undefined, '', '  \n']) {
    const res = mergeOkioApp(empty, entry)
    assert.equal(res.ok, true)
    if (!res.ok) return
    assert.equal(res.changed, true)
    const parsed = JSON.parse(res.text)
    assert.deepEqual(parsed.env, {})
    assert.equal(parsed.apps.length, 1)
    assert.equal(parsed.apps[0].name, 'Okio')
  }
})

test('mergeOkioApp: JSON roto o con forma inesperada da error y no toca nada', () => {
  const entry = buildOkioApp({ exe: 'C:\\Okio\\Okio.exe', appPath: 'C:\\Okio', packaged: true, imagePath: 'C:\\Okio\\icon.png' })
  const broken = mergeOkioApp('{ no es json', entry)
  assert.equal(broken.ok, false)
  if (!broken.ok) assert.match(broken.error, /JSON/)
  const noList = mergeOkioApp(JSON.stringify({ env: {}, apps: 'x' }), entry)
  assert.equal(noList.ok, false)
  const array = mergeOkioApp('[]', entry)
  assert.equal(array.ok, false)
})

test('okioEntryState: missing, current, outdated y unknown', () => {
  const entry = buildOkioApp({ exe: 'C:\\Okio\\Okio.exe', appPath: 'C:\\Okio', packaged: true, imagePath: 'C:\\Okio\\icon.png' })
  const text = mergeOkioApp(null, entry)
  assert.equal(text.ok, true)
  if (!text.ok) return
  assert.equal(okioEntryState(null, entry.cmd), 'missing')
  assert.equal(okioEntryState(JSON.stringify({ apps: [{ name: 'Otra', cmd: 'x' }] }), entry.cmd), 'missing')
  assert.equal(okioEntryState(text.text, entry.cmd), 'current')
  assert.equal(okioEntryState(text.text, 'otro.exe --stream'), 'outdated')
  assert.equal(okioEntryState(text.text), 'current')
  assert.equal(okioEntryState('{ roto', entry.cmd), 'unknown')
  assert.equal(okioEntryState(JSON.stringify({ apps: {} }), entry.cmd), 'unknown')
})

test('versiones de Sunshine: parseo y comparación numérica', () => {
  assert.deepEqual(parseSunshineVersion('v2025.122.0'), [2025, 122, 0])
  assert.deepEqual(parseSunshineVersion('2025.924.143402'), [2025, 924, 143402])
  assert.equal(parseSunshineVersion('nightly'), null)
  assert.equal(compareSunshineVersions('v2025.122.0', 'v2025.122.0'), 0)
  assert.equal(compareSunshineVersions('v2025.122.1', 'v2025.122.0'), 1)
  assert.equal(compareSunshineVersions('v2025.9.0', 'v2025.122.0'), -1)
  assert.equal(compareSunshineVersions('v2025.122', 'v2025.122.0'), 0)
})

test('pickSunshineMsi: coge la release estable más nueva con MSI de Windows en un host permitido', () => {
  const releases = [
    { tag_name: 'v2025.200.0', draft: true, prerelease: false, assets: [{ name: 'sunshine-windows-amd64.msi', browser_download_url: 'https://github.com/x/y/releases/download/v2025.200.0/sunshine-windows-amd64.msi' }] },
    { tag_name: 'v2025.300.0', draft: false, prerelease: true, assets: [{ name: 'sunshine-windows-amd64.msi', browser_download_url: 'https://github.com/x/y/releases/download/v2025.300.0/sunshine-windows-amd64.msi' }] },
    {
      tag_name: 'v2025.122.0',
      draft: false,
      prerelease: false,
      published_at: '2025-01-01T00:00:00Z',
      assets: [
        { name: 'sunshine-linux-x86_64.AppImage', browser_download_url: 'https://github.com/x/y/releases/download/v2025.122.0/sunshine-linux-x86_64.AppImage' },
        { name: 'sunshine-windows-x64.msi', browser_download_url: 'https://github.com/x/y/releases/download/v2025.122.0/sunshine-windows-x64.msi' }
      ]
    },
    {
      tag_name: 'v2025.100.0',
      draft: false,
      prerelease: false,
      assets: [{ name: 'sunshine-windows-amd64.msi', browser_download_url: 'https://github.com/x/y/releases/download/v2025.100.0/sunshine-windows-amd64.msi' }]
    }
  ]
  const picked = pickSunshineMsi(releases)
  assert.deepEqual(picked, {
    version: 'v2025.122.0',
    url: 'https://github.com/x/y/releases/download/v2025.122.0/sunshine-windows-x64.msi',
    fileName: 'sunshine-windows-x64.msi',
    publishedAt: '2025-01-01T00:00:00Z'
  })
  assert.equal(pickSunshineMsi('x'), null)
  // Un host que no sea GitHub se descarta.
  const evil = [{ tag_name: 'v2025.1.0', assets: [{ name: 'sunshine-windows-amd64.msi', browser_download_url: 'https://evil.example/sunshine-windows-amd64.msi' }] }]
  assert.equal(pickSunshineMsi(evil), null)
  const http = [{ tag_name: 'v2025.1.0', assets: [{ name: 'sunshine-windows-amd64.msi', browser_download_url: 'http://github.com/sunshine-windows-amd64.msi' }] }]
  assert.equal(pickSunshineMsi(http), null)
})

test('lanAddresses: IPv4 no internas, sin APIPA, privadas primero y sin duplicados', () => {
  const iface = (address: string, extra: Record<string, unknown> = {}): any => ({
    address,
    netmask: '255.255.255.0',
    mac: '00:00:00:00:00:00',
    family: 'IPv4',
    internal: false,
    cidr: `${address}/24`,
    ...extra
  })
  const addrs = lanAddresses({
    Ethernet: [iface('8.8.8.8'), iface('192.168.1.20')],
    WiFi: [iface('10.0.0.5'), iface('172.16.0.9'), iface('169.254.3.4'), iface('192.168.1.20')],
    Loopback: [iface('127.0.0.1', { internal: true })],
    IPv6: [{ ...iface('::1'), address: 'fe80::1', family: 'IPv6' } as any]
  })
  assert.deepEqual(addrs, ['192.168.1.20', '10.0.0.5', '172.16.0.9', '8.8.8.8'])
  assert.deepEqual(lanAddresses(undefined), [])
  assert.equal(typeof SUNSHINE_PORT, 'number')
})

test('pickVigemInstaller: exe de ViGEmBus desde GitHub y rechaza otros hosts o assets', () => {
  const ok = {
    tag_name: 'v1.22.0',
    assets: [
      { name: 'notes.txt', browser_download_url: 'https://github.com/nefarius/ViGEmBus/releases/download/v1.22.0/notes.txt' },
      {
        name: 'ViGEmBus_1.22.0_x64_x86_arm64.exe',
        browser_download_url: 'https://github.com/nefarius/ViGEmBus/releases/download/v1.22.0/ViGEmBus_1.22.0_x64_x86_arm64.exe'
      }
    ]
  }
  const rel = pickVigemInstaller(ok)
  assert.ok(rel)
  assert.equal(rel.version, '1.22.0')
  assert.equal(rel.fileName, 'ViGEmBus_1.22.0_x64_x86_arm64.exe')
  assert.equal(
    rel.url,
    'https://github.com/nefarius/ViGEmBus/releases/download/v1.22.0/ViGEmBus_1.22.0_x64_x86_arm64.exe'
  )
  const evil = {
    tag_name: 'v1.22.0',
    assets: [
      {
        name: 'ViGEmBus_1.22.0_x64.exe',
        browser_download_url: 'https://evil.example/ViGEmBus_1.22.0_x64.exe'
      }
    ]
  }
  assert.equal(pickVigemInstaller(evil), null)
  assert.equal(pickVigemInstaller({ tag_name: 'v1', assets: [{ name: 'other.exe', browser_download_url: 'https://github.com/x.exe' }] }), null)
  assert.equal(pickVigemInstaller(null), null)
})
