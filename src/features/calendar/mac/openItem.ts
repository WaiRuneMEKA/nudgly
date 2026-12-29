import { useSyncExternalStore } from 'react'
import type { LocalDate } from '../../../../shared/localTime'
import type { VisibleItem } from '../../../data/visibleItems'

/** The item that is open on a Mac, on the calendar or on Tasks, in a popover or in the panel beside a day. */
export interface OpenItem {
  /** As in data-entry, or null while it loads */
  entryId: string | null
  /** As the form has it, also when that is not saved */
  item: VisibleItem | null
  /**
   * Of a series, the key of the occurrence that is open. The item then has the schedule and the state of
   * this one alone, and the other occurrences stay as they are stored. Null when all of the item is open.
   */
  aloneKey: string | null
  /** The entry of what a try to save has created without an answer. It must not show beside the open one. */
  copyId: string | null
  /** The days that it covers, or null without a date */
  days: { first: LocalDate; last: LocalDate } | null
  /** Whether something is not saved. Until it is, nothing can be dragged. */
  isChanged: boolean
}

/** An item that has no place in the calendar */
export const NO_PLACE = { entryId: null, item: null, aloneKey: null, copyId: null, days: null }

/** Null when nothing is open. */
let openItem: OpenItem | null = null
/** Where the item goes beside a day, or null when there is no room */
let panel: HTMLElement | null = null
/** Saves the item and closes it. When it cannot be saved, it stays open and forgets what comes next. */
let close: (() => void) | null = null
let next: (() => void) | null = null
/** A press starts to close it, and its click comes after. When the press fails, the click does nothing. */
let hasPressFailed = false
/** Where the item was clicked. One over several weeks has an element in each of them. */
let clickedAt: { x: number; y: number } | null = null

const listeners = new Set<() => void>()
const emit = () => {
  for (const listener of listeners) listener()
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function setOpenItem(item: OpenItem | null) {
  openItem = item
  emit()
}
export const getOpenItem = () => openItem
export const useOpenItem = () => useSyncExternalStore(subscribe, getOpenItem)

export function setItemPanel(element: HTMLElement | null) {
  if (panel === element) return
  panel = element
  emit()
}
export const useItemPanel = () => useSyncExternalStore(subscribe, () => panel)

export function setItemCloser(closer: (() => void) | null) {
  close = closer
  hasPressFailed = false
}
export function closeOpenItem() {
  close?.()
}

/** Closes the item first. The calendar goes on when it is on top again. False when nothing is open. */
export function closeOpenItemFor(action: () => void): boolean {
  if (!close) return false
  if (hasPressFailed) return true
  next = action
  close()
  return true
}
export function dropNextAction() {
  next = null
  hasPressFailed = true
}
/** For every new press or key */
export function startPress() {
  hasPressFailed = false
}

/** What ends a press. The button can also be let go of where this page does not notice. */
const RELEASES = ['mouseup', 'mousemove', 'dragend', 'contextmenu', 'blur'] as const
let click: Promise<void> = Promise.resolve()
/** For every press of a button of the mouse */
export function startClick() {
  click = new Promise((resolve) => {
    const listeners = new AbortController()
    const handleRelease = (event: Event) => {
      if (event instanceof MouseEvent && event.type === 'mousemove' && event.buttons !== 0) return
      // Fields lose the focus too.
      if (event.type === 'blur' && event.target !== window) return
      listeners.abort()
      // The click comes right after this.
      window.setTimeout(resolve)
    }
    for (const type of RELEASES) {
      window.addEventListener(type, handleRelease, { capture: true, signal: listeners.signal })
    }
  })
}
/**
 * Ends when no button is down any more and its click is over. A question that opens between the two would
 * take the click away from what was pressed.
 */
export const waitForClick = () => click

export function takeNextAction(): (() => void) | null {
  const action = next
  next = null
  return action
}

export function setClickedAt(point: { x: number; y: number } | null) {
  clickedAt = point
}
export const getClickedAt = () => clickedAt

/** The attribute of what an item shows, in a popover or in the panel. Clicks on it are not outside. */
export const ITEM_VIEW = 'data-item-view'

/** The elements of an entry in the calendar or in Tasks that can be seen, and not one that fades away. */
export const findEntryElements = (entryId: string): HTMLElement[] =>
  [
    ...document.querySelectorAll<HTMLElement>(
      `[data-layout="mac"] [data-entry="${entryId}"]:not([data-ghost], [data-ghost] *)`,
    ),
  ].filter((element) => {
    const { width, height } = element.getBoundingClientRect()
    return width > 0 && height > 0 && getComputedStyle(element).visibility !== 'hidden'
  })

/** Whether some of it is in the visible part of what scrolls around it. */
export function isInSight(element: HTMLElement): boolean {
  const box = element.getBoundingClientRect()
  for (let frame = element.parentElement; frame; frame = frame.parentElement) {
    if (!/auto|scroll/.test(getComputedStyle(frame).overflowY)) continue
    const visible = frame.getBoundingClientRect()
    if (box.bottom <= visible.top || box.top >= visible.bottom) return false
  }
  return true
}
