import { useEffect, useLayoutEffect, useRef } from 'react'
import { getShortcut, type Shortcut } from '../../../../shared/shortcuts'
import { isComposing } from '../../../lib/composition'
import { isMousePressed } from './useDragCancel'

export const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.matches('input, textarea, select'))

/** A dialog or a menu, which has keys of its own. Not one that only fades away */
const DIALOG = [':is([role=dialog], [role=alertdialog], [role=menu])', 'dialog[open]']
  .map((dialog) => `${dialog}:not([data-ghost], [data-ghost] *)`)
  .join()

/** Calls the handler for the keys of the calendar, but never while someone types or a dialog or a menu is open. */
export function useShortcuts(isEnabled: boolean, onShortcut: (shortcut: Shortcut) => void) {
  const latest = useRef(onShortcut)
  // Before the page is painted, so that no key or swipe meets the last one.
  useLayoutEffect(() => {
    latest.current = onShortcut
  })
  useEffect(() => {
    if (!isEnabled) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isComposing(event) || isTyping(event.target) || isMousePressed()) return
      if (document.querySelector(DIALOG)) return
      const shortcut = getShortcut(event)
      if (!shortcut) return
      const isStep = shortcut.type === 'previous' || shortcut.type === 'next'
      // The key must not type into the field that it opens.
      event.preventDefault()
      if (!event.repeat || isStep) latest.current(shortcut)
    }
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('keydown', handleKey)
    }
  }, [isEnabled])
}
