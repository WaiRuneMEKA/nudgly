import { useEffect, useLayoutEffect, useRef } from 'react'
import { useLayout } from '../app/useLayout'
import { FADE, prefersReducedMotion, startScene } from '../lib/motion'
import { useUnfinished } from '../lib/unfinished'

/** On a phone, a sheet at the bottom of the screen as on iOS. On a Mac, a small panel in the middle. */
const LOOKS = {
  phone: {
    dialog:
      'mx-auto mt-auto mb-0 w-full max-w-[430px] animate-sheet-in bg-transparent px-2 pb-[max(var(--safe-bottom),8px)] backdrop:animate-appear',
    group:
      'row-lines overflow-hidden rounded-[13px] bg-menu backdrop-blur-xl [--row-inset:0px]',
    message: 'px-4 py-3.5 text-[13px] text-label-2',
    detail: '',
    button: 'press-row block h-[57px] w-full text-[20px]',
    cancel: 'mt-2 rounded-[13px] bg-bg-row font-semibold',
  },
  mac: {
    dialog:
      'm-auto w-[260px] animate-appear rounded-[13px] border border-mac-line-strong bg-mac-popover p-4 text-[13px] shadow-menu',
    group: '',
    message: 'pb-3.5 leading-[17px] font-semibold',
    detail: 'mt-1.5 block text-[12px] leading-4 font-normal',
    button:
      'press-row mt-1.5 block h-7 w-full rounded-[6px] bg-control font-medium pointer-coarse:h-11',
    cancel: '',
  },
}

interface Props {
  message: string
  /** What else there is to know, after the message */
  detail?: string | undefined
  actions: { label: string; onPress: () => void; isDestructive?: boolean }[]
  cancelLabel?: string
  onCancel: () => void
}

/** Asks before something is lost, or which of several things is meant. */
export function ActionSheet({
  message,
  detail,
  actions,
  cancelLabel = 'Cancel',
  onCancel,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useUnfinished(true)
  const layout = useLayout()
  const look = LOOKS[layout]
  const latestLayout = useRef(layout)
  useLayoutEffect(() => {
    latestLayout.current = layout
  })
  useEffect(() => {
    dialog.current?.showModal()
    // Not the first button, which is the one that loses something.
    dialog.current?.focus()
  }, [])

  // The browser closes a dialog at once. What it showed leaves on its own.
  useLayoutEffect(() => {
    const element = dialog.current
    if (!element) return
    return () => {
      const box = element.getBoundingClientRect()
      queueMicrotask(() => {
        if (element.isConnected || box.height === 0) return
        const scene = startScene()
        const host = document.createElement('div')
        host.className = 'pointer-events-none fixed inset-0 z-50'
        const dim = document.createElement('div')
        dim.className = 'absolute inset-0 bg-sheet-dim'
        scene.addGhost(document.body, host)
        host.append(dim)
        element.classList.remove('animate-sheet-in', 'animate-appear')
        scene.addGhost(host, element, box)
        if (latestLayout.current === 'mac' || prefersReducedMotion()) {
          scene.animate(host, [{ opacity: 1 }, { opacity: 0 }], FADE)
          return
        }
        scene.animate(dim, [{ opacity: 1 }, { opacity: 0 }])
        scene.animate(element, [{ transform: 'translateY(0)' }, { transform: 'translateY(100%)' }])
      })
    }
  }, [])

  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      aria-label={detail === undefined ? message : `${message} ${detail}`}
      onCancel={(event) => {
        event.preventDefault()
        onCancel()
      }}
      onClick={(event) => {
        // The space around the buttons. A question of a Mac waits for an answer.
        if (event.target === dialog.current && layout === 'phone') onCancel()
      }}
      className={`text-center text-label outline-none backdrop:bg-sheet-dim ${look.dialog}`}
    >
      <div className={look.group}>
        <p className={look.message}>
          {message}
          {detail !== undefined && <span className={look.detail}> {detail}</span>}
        </p>
        {actions.map(({ label, onPress, isDestructive }) => (
          <button
            key={label}
            type="button"
            onClick={onPress}
            className={`${look.button} ${isDestructive ? 'text-accent' : ''}`}
          >
            {label}
          </button>
        ))}
      </div>
      <button type="button" onClick={onCancel} className={`${look.button} ${look.cancel}`}>
        {cancelLabel}
      </button>
    </dialog>
  )
}
