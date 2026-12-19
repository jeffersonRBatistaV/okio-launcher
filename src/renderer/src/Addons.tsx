import { t } from '../../shared/i18n.ts'
import { GeneratedArt } from './components.tsx'
import { useEffect, useState } from 'react'
import type { AddonInfo } from '../../shared/types.ts'
import { api } from './util.ts'

export function Addons() {
  const [addons, setAddons] = useState<AddonInfo[] | null>(null)
  const [url, setUrl] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.listAddons().then(setAddons)
  }, [])

  async function install() {
    setBusy(true)
    setError(null)
    try {
      setAddons(await api.installAddon(url))
      setUrl('')
    } catch (err) {
      setError(String(err).replace(/^Error: (Error invoking remote method '[^']+': )?(Error: )?/, ''))
    } finally {
      setBusy(false)
    }
  }

  async function remove(source: string) {
    setAddons(await api.removeAddon(source))
  }

  return (
    <>
      <header className="topbar">
        <h1>Addons</h1>
      </header>
      <div className="addons-page">
        <p className="muted">
          {t('Un addon es un servicio web que añade catálogos y fuentes de descarga, con el mismo formato que los addons de Stremio. Pega la URL de su')} <code>manifest.json</code>{t('. Se admiten descargas directas por https y fuentes BitTorrent por info hash o magnet.')}
        </p>
        <form
          className="install"
          onSubmit={(e) => {
            e.preventDefault()
            if (url.trim()) install()
          }}
        >
          <input
            className="search wide"
            placeholder="https://…/manifest.json"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <button className="play small" disabled={busy || !url.trim()}>
            {busy ? t('Instalando…') : t('Instalar')}
          </button>
        </form>
        {error && <p className="error">{error}</p>}

        <h2>{t('Instalados')}</h2>
        {!addons ? (
          <p className="muted">{t('Cargando…')}</p>
        ) : (
          <div className="addon-list">
            {addons.map((a) => (
              <div className="addon" key={a.source}>
                <div className="addon-logo">
                  {a.manifest?.logo ? <img src={a.manifest.logo} alt="" /> : <GeneratedArt name={a.manifest?.name ?? a.source} />}
                </div>
                <div className="addon-body">
                  <div className="addon-name">
                    {a.manifest?.name ?? a.source}
                    {a.manifest && <span className="muted"> v{a.manifest.version}</span>}
                    {a.builtin && <span className="tag">{t('Integrado')}</span>}
                  </div>
                  {a.manifest?.description && <div className="muted">{a.manifest.description}</div>}
                  {a.manifest && (
                    <div className="addon-caps">
                      {a.manifest.catalogs.length > 0 && <span>{t('Catálogos:')} {a.manifest.catalogs.map((c) => c.name).join(', ')}</span>}
                      {!!a.manifest.idPrefixes?.length && <span>{t('Fuentes para ids:')} {a.manifest.idPrefixes.join(', ')}</span>}
                    </div>
                  )}
                  {a.error && <div className="error">{t('No responde:')} {a.error}</div>}
                  {!a.builtin && <div className="addon-url">{a.source}</div>}
                </div>
                {!a.builtin && (
                  <button className="ghost" onClick={() => remove(a.source)}>
                    {t('Quitar')}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
}
