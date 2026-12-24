import { useEffect, useLayoutEffect, useRef } from 'react'
import { FADE, prefersReducedMotion, startScene } from '../lib/motion'

interface Props {
  message: string
  actions: { label: string; onPress: () => void; isDestructive?: boolean }[]
  cancelLabel?: string
  onCancel: () => void
}

/** Asks before something is lost, at the bottom of the screen as on iOS. */
export function ActionSheet({ message, actions, cancelLabel = 'Cancel', onCancel }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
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
        element.classList.remove('animate-sheet-in')
        scene.addGhost(host, element, box)
        if (prefersReducedMotion()) {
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
      aria-label={message}
      onCancel={(event) => {
        event.preventDefault()
        onCancel()
      }}
      onClick={(event) => {
        // The space around the buttons
        if (event.target === dialog.current) onCancel()
      }}
      className="mx-auto mt-auto mb-0 w-full max-w-[430px] animate-sheet-in bg-transparent px-2 outline-none pb-[max(var(--safe-bottom),8px)] text-center text-label backdrop:animate-appear backdrop:bg-sheet-dim"
    >
      <div className="row-lines overflow-hidden rounded-[13px] bg-menu backdrop-blur-xl [--row-inset:0px]">
        <p className="px-4 py-3.5 text-[13px] text-label-2">{message}</p>
        {actions.map(({ label, onPress, isDestructive }) => (
          <button
            key={label}
            type="button"
            onClick={onPress}
            className={`press-row block h-[57px] w-full text-[20px] ${isDestructive ? 'text-accent' : ''}`}
          >
            {label}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={onCancel}
        className="press-row mt-2 block h-[57px] w-full rounded-[13px] bg-bg-row text-[20px] font-semibold"
      >
        {cancelLabel}
      </button>
    </dialog>
  )
}
