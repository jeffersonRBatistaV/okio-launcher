import { locale, t } from '../../shared/i18n.ts'
import { useEffect, useState } from 'react'
import type { CalendarMonth, CatalogItem } from '../../shared/types.ts'
import { EmptyState, ICONS } from './components.tsx'
import { ItemCard } from './rows.tsx'
import { api, thumb } from './util.ts'

const WEEKDAYS = [t('lun'), t('mar'), t('mié'), t('jue'), t('vie'), t('sáb'), t('dom')]

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return d.toISOString().slice(0, 7)
}

function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  const s = new Date(y, m - 1, 1).toLocaleDateString(locale(), { month: 'long', year: 'numeric' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function dayLabel(date: string): string {
  const s = new Date(date + 'T00:00:00').toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

const state = { month: new Date().toISOString().slice(0, 7), wishlistOnly: false }

export function Calendar({ onOpen, libraryVersion }: { onOpen: (titleId: string) => void; libraryVersion: number }) {
  const [month, setMonth] = useState(state.month)
  const [wishlistOnly, setWishlistOnly] = useState(state.wishlistOnly)
  const [data, setData] = useState<CalendarMonth | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  Object.assign(state, { month, wishlistOnly })

  useEffect(() => {
    api.calendarMonth(month, wishlistOnly).then((d) => {
      setData(d)
      const todayIso = new Date().toISOString().slice(0, 10)
      // Selecciona hoy si es este mes y hay algo; si no, el primer día con lanzamientos.
      setSelected(d.days.find((x) => x.date === todayIso)?.date ?? d.days[0]?.date ?? null)
    })
  }, [month, wishlistOnly, libraryVersion])

  const byDate = new Map((data?.days ?? []).map((d) => [d.date, d.items]))
  const [y, m] = month.split('-').map(Number)
  const firstWeekday = (new Date(y, m - 1, 1).getDay() + 6) % 7 // lunes = 0
  const daysInMonth = new Date(y, m, 0).getDate()
  const todayIso = new Date().toISOString().slice(0, 10)
  const cells: (string | null)[] = [
    ...Array(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
  ]
  const total = (data?.days ?? []).reduce((s, d) => s + d.items.length, 0)
  const selectedItems: CatalogItem[] = (selected && byDate.get(selected)) || []

  return (
    <>
      <header className="topbar">
        <h1>{t('Calendario')}</h1>
      </header>
      <div className="filters">
        <button className="arrow" onClick={() => setMonth(shiftMonth(month, -1))} disabled={!!data && month <= data.first}>
          ‹
        </button>
        <div className="month-label">{monthLabel(month)}</div>
        <button className="arrow" onClick={() => setMonth(shiftMonth(month, 1))} disabled={!!data && month >= data.last}>
          ›
        </button>
        <button className="chip" onClick={() => setMonth(todayIso.slice(0, 7))}>
          {t('Hoy')}
        </button>
        <button className={`chip ${wishlistOnly ? 'active' : ''}`} onClick={() => setWishlistOnly((v) => !v)}>
          {t('♥ Solo mi lista')}
        </button>
        <span className="count">{total} {t('lanzamientos este mes')}</span>
      </div>

      <div className="calendar">
        {WEEKDAYS.map((d) => (
          <div key={d} className="cal-head">
            {d}
          </div>
        ))}
        {cells.map((date, i) => {
          if (!date) return <div key={`e${i}`} className="cal-cell empty-cell" />
          const items = byDate.get(date) ?? []
          return (
            <button
              key={date}
              className={`cal-cell ${date === selected ? 'selected' : ''} ${date === todayIso ? 'today' : ''} ${items.length ? 'has' : ''}`}
              onClick={() => items.length && setSelected(date)}
            >
              <span className="cal-day">{Number(date.slice(8))}</span>
              <span className="cal-icons">
                {items.slice(0, 3).map((it) =>
                  it.iconUrl ? <img key={it.titleId} src={thumb(it.iconUrl, 96)} alt="" loading="lazy" /> : <i key={it.titleId} />
                )}
              </span>
              {items.length > 3 && <span className="cal-more">+{items.length - 3}</span>}
              {items.some((it) => it.wished) && <span className="cal-heart">♥</span>}
            </button>
          )
        })}
      </div>

      {selected && selectedItems.length > 0 && (
        <section className="agenda">
          <h2>
            {dayLabel(selected)} <span className="muted">{selectedItems.length === 1 ? t('1 juego') : t('{0} juegos', selectedItems.length)}</span>
          </h2>
          <div className="grid compact">
            {selectedItems.map((it) => (
              <ItemCard key={it.titleId} item={it} showDate={false} onOpen={() => onOpen(it.titleId)} />
            ))}
          </div>
        </section>
      )}
      {data && total === 0 && (
        <EmptyState icon={wishlistOnly ? ICONS.heart : ICONS.calendar} title={wishlistOnly ? t('Nada de tu lista este mes') : t('Sin lanzamientos este mes')}>
          {wishlistOnly ? t('Ningún juego de tu lista de deseos sale este mes. Prueba con otro mes.') : t('No hay lanzamientos registrados este mes.')}
        </EmptyState>
      )}
    </>
  )
}
