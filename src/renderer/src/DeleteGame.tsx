import { t } from '../../shared/i18n.ts'
import { useEffect, useId, useRef, useState } from 'react'
import type { Game, GameFile } from '../../shared/types.ts'
import { api, formatSize } from './util.ts'

export interface DeleteTarget {
  titleId: string
  name: string
  /** Ficheros conocidos; null si aún no se han podido leer (se borra todo igualmente). */
  files: GameFile[] | null
  basePath?: string | null
}

export function gameDeleteTarget(game: Game): DeleteTarget {
  return {
    titleId: game.titleId,
    name: game.meta?.name ?? game.name,
    files: [game.baseFile, ...game.updates, ...game.dlc].filter((f): f is GameFile => !!f),
    basePath: game.baseFile?.path ?? null
  }
}

/** Diálogo de confirmación y estado del borrado de los ficheros de un juego. */
export function useGameDeletion(onStatus: (s: string) => void) {
  const [request, setRequest] = useState<{ target: DeleteTarget; files?: GameFile[]; onDone?: (whole: boolean) => void } | null>(null)
  const deleteGame = (target: DeleteTarget, files?: GameFile[], onDone?: (whole: boolean) => void) => {
    setRequest({ target, files, onDone })
  }
  const dialog = request ? (
    <DeleteGameDialog
      target={request.target}
      files={request.files}
      onClose={() => setRequest(null)}
      onStatus={onStatus}
      onDone={request.onDone}
    />
  ) : null
  return { deleteGame, deleteDialog: dialog }
}

function DeleteGameDialog({
  target,
  files,
  onClose,
  onStatus,
  onDone
}: {
  /** undefined: todo el juego; si no, solo esos ficheros. */
  files?: GameFile[]
  target: DeleteTarget
  onClose: () => void
  onStatus: (s: string) => void
  onDone?: (whole: boolean) => void
}) {
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const whole = files === undefined
  const known = whole ? target.files : files
  const selected = known ?? []
  const size = selected.reduce((n, f) => n + f.size, 0)
  const keepsSaves = !!target.basePath && selected.some((f) => f.path === target.basePath)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.querySelector<HTMLButtonElement>('.actions .ghost')?.focus({ preventScroll: true })
    const back = () => {
      if (!busyRef.current) closeRef.current()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      back()
    }
    el.addEventListener('padback', back)
    el.addEventListener('keydown', onKey)
    return () => {
      el.removeEventListener('padback', back)
      el.removeEventListener('keydown', onKey)
    }
  }, [])

  async function confirm() {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try {
      const res = await api.deleteGameFiles(target.titleId, whole ? undefined : selected.map((f) => f.path))
      if (res.failed.length) {
        onStatus(t('No se pudieron mover {0} ficheros a la Papelera. Cierra Eden si está abierto e inténtalo de nuevo.', res.failed.length))
        onClose()
        return
      }
      if (res.removed === 0) {
        onStatus(t('{0} ya no está instalado', target.name))
        onDone?.(whole)
        onClose()
        return
      }
      onStatus(
        whole
          ? t('{0} se ha movido a la Papelera', target.name)
          : t('{0} {1} a la Papelera', res.removed, res.removed === 1 ? t('fichero movido') : t('ficheros movidos'))
      )
      onDone?.(whole)
      onClose()
    } catch (err) {
      onStatus(t('No se pudo eliminar: {0}', String(err)))
      onClose()
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return (
    <div
      className="modal-back"
      data-pad-modal=""
      ref={ref}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busyRef.current) onClose()
      }}
    >
      <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId}>{t('¿Eliminar {0}?', target.name)}</h2>
        <p>
          {selected.length > 0
            ? selected.length === 1
              ? t('Se moverá {0} ({1}) a la Papelera de reciclaje. Podrás recuperarlo desde ahí.', selected[0].fileName, formatSize(size))
              : t('Se moverán {0} ficheros ({1}) a la Papelera de reciclaje. Podrás recuperarlos desde ahí.', selected.length, formatSize(size))
            : t('Se moverán a la Papelera de reciclaje todos los archivos de {0}. Podrás recuperarlos desde ahí.', target.name)}
          {keepsSaves && ` ${t('Las horas jugadas y las partidas guardadas de Eden se conservan.')}`}
        </p>
        {whole && (
          <p className="muted">{t('Dejará de aparecer en tu biblioteca.')}</p>
        )}
        <div className="actions">
          <button className="play danger" disabled={busy} onClick={confirm}>
            {busy ? t('Moviendo…') : t('Mover a la Papelera')}
          </button>
          <button className="ghost" disabled={busy} onClick={onClose}>
            {t('Cancelar')}
          </button>
        </div>
      </div>
    </div>
  )
}
