import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildUpdateScript, canSelfUpdate, compareAppVersions, parseAppVersion, pickAppRelease } from '../src/main/app-update.ts'

test('parseAppVersion y compareAppVersions con alpha/beta/rc', () => {
  assert.deepEqual(parseAppVersion('v0.1.0-alpha.1'), { major: 0, minor: 1, patch: 0, pre: ['alpha', '1'] })
  assert.deepEqual(parseAppVersion('0.1.0'), { major: 0, minor: 1, patch: 0, pre: [] })
  assert.equal(parseAppVersion('nope'), null)

  assert.ok(compareAppVersions('v0.1.0-alpha.2', 'v0.1.0-alpha.1') > 0)
  assert.ok(compareAppVersions('v0.1.0-beta.1', 'v0.1.0-alpha.9') > 0)
  assert.ok(compareAppVersions('v0.1.0', 'v0.1.0-rc.1') > 0)
  assert.ok(compareAppVersions('v0.2.0', 'v0.1.9') > 0)
  assert.equal(compareAppVersions('0.1.0-alpha.1', 'v0.1.0-alpha.1'), 0)
})

test('pickAppRelease coge la última release con instalador de Windows, también prerelease', () => {
  const asset = (name: string, url = 'https://github.com/jeffersonRBatistaV/okio-launcher/releases/download/v0.2.0-alpha.1/' + name) => ({
    name,
    browser_download_url: url
  })
  const releases = [
    { tag_name: 'v0.1.0-alpha.1', draft: false, assets: [asset('Okio-Setup-0.1.0-alpha.1-x64.exe')], html_url: 'https://github.com/jeffersonRBatistaV/okio-launcher/releases/tag/v0.1.0-alpha.1' },
    {
      tag_name: 'v0.1.0-alpha.2',
      draft: false,
      prerelease: true,
      assets: [asset('Okio-Setup-0.1.0-alpha.2-x64.exe', 'https://github.com/jeffersonRBatistaV/okio-launcher/releases/download/v0.1.0-alpha.2/Okio-Setup-0.1.0-alpha.2-x64.exe')],
      html_url: 'https://github.com/jeffersonRBatistaV/okio-launcher/releases/tag/v0.1.0-alpha.2'
    },
    { tag_name: 'v9.9.9', draft: true, assets: [asset('Okio-Setup-9.9.9-x64.exe')] },
    { tag_name: 'v1.0.0', draft: false, assets: [asset('Okio-Setup-1.0.0-x64.exe', 'https://evil.example/Okio-Setup.exe')] },
    { tag_name: 'v1.0.1', draft: false, assets: [asset('Okio-1.0.1-win32-x64.zip')] },
    { tag_name: 'v1.0.2', draft: false, assets: [asset('Okio-Setup-1.0.2-arm64.exe')] }
  ]
  const picked = pickAppRelease(releases, 'x64')
  assert.equal(picked?.version, '0.1.0-alpha.2')
  assert.equal(picked?.fileName, 'Okio-Setup-0.1.0-alpha.2-x64.exe')
  assert.equal(picked?.releaseUrl, 'https://github.com/jeffersonRBatistaV/okio-launcher/releases/tag/v0.1.0-alpha.2')
  assert.equal(pickAppRelease(releases, 'arm64')?.version, '1.0.2')
  assert.equal(pickAppRelease([], 'x64'), null)
})

test('buildUpdateScript espera al proceso, ejecuta el instalador y reabre Okio', () => {
  const script = buildUpdateScript({ pid: 123, installerPath: "C:\\Temp\\Okio's Setup.exe" })
  assert.ok(script.includes('Wait-Process -Id 123 -Timeout 60'))
  assert.ok(script.includes("$installer = 'C:\\Temp\\Okio''s Setup.exe'"))
  assert.ok(script.includes("-ArgumentList '/S'"))
  assert.ok(script.includes('Start-Process'))
  assert.ok(canSelfUpdate('C:\\Okio\\Okio.exe'))
  assert.equal(canSelfUpdate('C:\\Okio\\electron.exe'), false)
})
