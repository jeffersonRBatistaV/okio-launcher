import { locale, t } from '../../shared/i18n.ts'

export const api = window.api

export function formatSize(bytes: number | null | undefined): string {
  if (!bytes) return '—'
  const gb = bytes / 1024 ** 3
  if (gb >= 1) return `${gb.toFixed(1)} GB`
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/** Versión de Switch: cada parche suma 65536 (v65536 = parche 1). */
export function formatVersion(v: number | null): string {
  if (v == null) return ''
  return v === 0 ? 'v0' : t('parche {0}', v >> 16)
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso + 'T00:00:00')
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(locale(), { year: 'numeric', month: 'short', day: 'numeric' })
}

export function youtubeSearch(name: string): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(name + ' Nintendo Switch trailer')}`
}

export function eshopSearch(name: string): string {
  return `https://www.nintendo.com/us/search/#q=${encodeURIComponent(name)}&p=1&cat=gme&sort=df`
}

export function formatHours(seconds: number): string {
  if (seconds <= 0) return ''
  const h = seconds / 3600
  if (h < 1) return `${Math.max(1, Math.round(seconds / 60))} min`
  return `${h < 10 ? h.toFixed(1).replace('.0', '') : Math.round(h)} h`
}

export function timeAgo(ms: number | null | undefined): string {
  if (!ms) return ''
  const diff = Date.now() - ms
  const day = 86_400_000
  if (diff < 60 * 60 * 1000) return t('hace un momento')
  if (diff < day) return t('hace {0} h', Math.round(diff / 3_600_000))
  const days = Math.round(diff / day)
  if (days === 1) return t('ayer')
  if (days < 30) return t('hace {0} días', days)
  const months = Math.round(days / 30)
  if (months < 12) return t('hace {0} {1}', months, months === 1 ? t('mes') : t('meses'))
  const years = Math.round(days / 365)
  return t('hace {0} {1}', years, years === 1 ? t('año') : t('años'))
}

export function isHomebrewKey(titleId: string): boolean {
  return titleId.startsWith('addon:')
}

/** Versión reducida y cacheada de una imagen remota (ver src/main/thumbs.ts). */
export function thumb(url: string | null | undefined, width = 336): string | undefined {
  if (!url) return undefined
  if (!/^https:\/\//i.test(url)) return url
  // Chromium limita a 6 peticiones simultáneas por "servidor": se reparten entre 32 nombres.
  let h = 0
  for (let i = 0; i < url.length; i++) h = (h * 31 + url.charCodeAt(i)) | 0
  return `zthumb://i${Math.abs(h) % 32}/?w=${width}&u=${encodeURIComponent(url)}`
}

/**
 * Texto para la barra de estado tras pedir abrir un juego, o null si no hay que decir nada
 * (pending: Okio está preguntando antes si usar una partida de la nube).
 */
export function launchMessage(res: { ok: boolean; error?: string; pending?: boolean }, name: string): string | null {
  if (res.pending) return null
  return res.ok ? t('Abriendo {0} en Eden', name) : `Error: ${res.error}`
}
