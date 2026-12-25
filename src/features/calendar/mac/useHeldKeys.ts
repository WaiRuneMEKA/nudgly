import { useEffect } from 'react'
import { isTyping } from './useShortcuts'

/**
 * A key that is held down does its work once. Otherwise the same Return saves a new item, opens the next
 * one with the button that gets the focus back, and saves that too.
 */
export function useHeldKeys() {
  useEffect(() => {
    let start: EventTarget | null = null
    const handleKey = (event: KeyboardEvent) => {
      const { key, target, repeat } = event
      if (!repeat) {
        start = target
        return
      }
      const isReturn = key === 'Enter' && !(target instanceof HTMLTextAreaElement)
      // Such as N, which must not type into the field that it has opened.
      const isLetter = key.length === 1 && isTyping(target) && target !== start
      if (!isReturn && !isLetter) return
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    window.addEventListener('keydown', handleKey, true)
    return () => {
      window.removeEventListener('keydown', handleKey, true)
    }
  }, [])
}
