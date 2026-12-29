import type { View } from './calendarViews.ts'

export type Shortcut =
  | { type: 'view'; view: View }
  | { type: 'new' | 'tasks' | 'today' | 'previous' | 'next' | 'search' | 'escape' | 'delete' }

/** What a keyboard event says. The code names the place of the key, whatever the language. */
export interface KeyPress {
  key: string
  code: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  isComposing: boolean
}

const LETTERS: Readonly<Record<string, Shortcut>> = {
  n: { type: 'new' },
  t: { type: 'tasks' },
  h: { type: 'today' },
  d: { type: 'view', view: 'day' },
  w: { type: 'view', view: 'week' },
  m: { type: 'view', view: 'month' },
  y: { type: 'view', view: 'year' },
  '/': { type: 'search' },
}
const OTHERS: Readonly<Record<string, Shortcut>> = {
  ArrowLeft: { type: 'previous' },
  ArrowRight: { type: 'next' },
  Escape: { type: 'escape' },
  Backspace: { type: 'delete' },
  Delete: { type: 'delete' },
}

/**
 * The shortcut of a key, or null. A keyboard in another script, such as Thai, has no such letters, so
 * the place of the key counts there. With Latin letters the letter counts, wherever it is.
 */
export function getShortcut(press: KeyPress): Shortcut | null {
  const { key, code } = press
  if (press.ctrlKey || press.metaKey || press.altKey || press.isComposing) return null
  if (key.length > 1) return OTHERS[key] ?? null
  const isLatin = key.charCodeAt(0) < 0x250
  const letter = isLatin ? key : code === 'Slash' ? '/' : code.replace(/^Key/, '')
  return LETTERS[letter.toLowerCase()] ?? null
}
