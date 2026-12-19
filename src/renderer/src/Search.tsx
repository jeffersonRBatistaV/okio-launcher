import { t } from '../../shared/i18n.ts'
import { useEffect, useRef, useState } from 'react'
import type { SearchResults } from '../../shared/types.ts'
import type { Nav } from './Home.tsx'
import { EmptyState, ICONS, SkeletonGrid } from './components.tsx'
import { GameCard, ItemCard, MetaCard, Row } from './rows.tsx'
import { api } from './util.ts'

let lastQuery = ''

export function Search({ nav }: { nav: Nav }) {
  const [q, setQ] = useState(lastQuery)
  const [res, setRes] = useState<SearchResults | null>(null)
  const [loading, setLoading] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  lastQuery = q

  useEffect(() => input.current?.focus(), [])

  useEffect(() => {
    if (!q.trim()) {
      setRes(null)
      return
    }
    let live = true
    setLoading(true)
    const t = setTimeout(async () => {
      const r = await api.searchAll(q)
      if (live) {
        setRes(r)
        setLoading(false)
      }
    }, 300)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [q])

  const empty = res && !res.library.length && !res.catalog.length && !res.addons.length

  return (
    <>
      <header className="topbar">
        <input
          ref={input}
          className="search big"
          placeholder={t('Busca en tu biblioteca, la eShop y tus addons…')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </header>
      {!q.trim() && (
        <EmptyState icon={ICONS.search} title={t('Busca en todas partes')}>
          {t('Tu biblioteca, la eShop y tus addons a la vez. Escribe el nombre de un juego, una editora o un autor de homebrew.')}
        </EmptyState>
      )}
      {loading && !res && q.trim() && <SkeletonGrid count={7} />}
      {empty && (
        <EmptyState icon={ICONS.search} title={t('Sin resultados para «{0}»', q.trim())}>
          {t('Revisa cómo está escrito o prueba con una palabra más corta.')}
        </EmptyState>
      )}
      {res && (
        <div className="rows">
          {res.library.length > 0 && (
            <Row title={t('En tu biblioteca')}>
              {res.library.map((g) => (
                <GameCard key={g.titleId} game={g} onOpen={() => nav.openTitle(g.titleId)} />
              ))}
            </Row>
          )}
          {res.catalog.length > 0 && (
            <Row title="Nintendo Switch" subtitle="eShop" onSeeAll={() => nav.discover({ search: q })}>
              {res.catalog.map((it) => (
                <ItemCard key={it.titleId} item={it} onOpen={() => nav.openTitle(it.titleId)} />
              ))}
            </Row>
          )}
          {res.addons.map((a) => (
            <Row key={`${a.source}-${a.catalogId}`} title={a.catalogName}>
              {a.metas.map((m) => (
                <MetaCard key={m.id} meta={m} onOpen={() => nav.openAddon(a.source, m)} />
              ))}
            </Row>
          ))}
        </div>
      )}
    </>
  )
}
