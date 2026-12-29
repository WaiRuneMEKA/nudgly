import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type FocusEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { useLayer } from '../../../app/layers'
import { isComposing } from '../../../lib/composition'
import {
  closeOpenItemFor,
  findEntryElements,
  ITEM_VIEW,
  NO_PLACE,
  setItemCloser,
  setOpenItem,
  startClick,
  startPress,
  takeNextAction,
  useItemPanel,
  type OpenItem,
} from '../../calendar/mac/openItem'
import { isTyping } from '../../calendar/mac/useShortcuts'
import { usePopoverPlace } from './usePopoverPlace'

const isInView = (target: EventTarget | null) =>
  target instanceof Element && target.closest(`[${ITEM_VIEW}], dialog`) !== null

/** Not a menu or a checkbox, which have nothing to delete */
const hasText = (target: EventTarget | null) =>
  isTyping(target) && !(target as HTMLElement).matches('select, [type=checkbox]')

/** The entry of the calendar that was clicked, also at its edges */
const getEntryId = (target: EventTarget | null) =>
  target instanceof Element
    ? (target.closest('[data-entry]') ??
        target.closest('[role=button]')?.querySelector('[data-entry]'))
        ?.getAttribute('data-entry')
    : undefined

interface Handlers {
  /** A click outside */
  onClose: () => void
  /** Return, when it means something else */
  onConfirm?: () => void
  /** Escape */
  onCancel: () => void
}

/** What closes an open item. It does not cover the calendar, so the whole window counts. */
function useClosing(entryId: string | null, handlers: Handlers) {
  const latest = useRef({ entryId, ...handlers })
  useLayoutEffect(() => {
    latest.current = { entryId, ...handlers }
  })
  useLayoutEffect(() => {
    setItemCloser(() => {
      latest.current.onClose()
    })
    return () => {
      setItemCloser(null)
    }
  }, [])
  useEffect(() => {
    const handlePress = ({ button, target }: MouseEvent) => {
      startPress()
      startClick()
      if (button !== 0 || isInView(target)) return
      const clickedId = getEntryId(target)
      if (clickedId != null && clickedId === latest.current.entryId) return
      latest.current.onClose()
    }
    // A link would change the address while the way back is still going on.
    const handleClick = (event: MouseEvent) => {
      const { target, button, metaKey, ctrlKey, shiftKey, altKey } = event
      const link = target instanceof Element && target.closest<HTMLElement>('a[href]')
      if (!link || isInView(target) || button !== 0) return
      if (metaKey || ctrlKey || shiftKey || altKey) return
      const clickedId = getEntryId(target)
      if (clickedId != null && clickedId === latest.current.entryId) {
        // A row of Tasks that is open already
        event.preventDefault()
        event.stopPropagation()
        return
      }
      const isWaiting = closeOpenItemFor(() => {
        // The row can be another element after the item was saved, such as in another group.
        const row = clickedId != null && !link.isConnected ? findEntryElements(clickedId)[0] : null
        const target = row === null ? link : row?.querySelector<HTMLElement>('a')
        target?.click()
      })
      if (!isWaiting) return
      event.preventDefault()
      event.stopPropagation()
    }
    const handleKey = (event: KeyboardEvent) => {
      const { key, target } = event
      if (event.defaultPrevented || isComposing(event)) return
      if (document.querySelector('dialog[open]:not([data-ghost])')) return
      const { onClose, onConfirm = onClose, onCancel } = latest.current
      const isInput = target instanceof HTMLInputElement
      const isView = target instanceof Element && target.matches(`[${ITEM_VIEW}]`)
      if (key === 'Escape') onCancel()
      else if (key === 'Enter' && isInView(target) && (isInput || isView || event.metaKey)) {
        if (!event.repeat) onConfirm()
      }
      // They delete text and never the open item, which has a button for that. Backspace can mean Back in
      // a browser.
      else if ((key !== 'Delete' && key !== 'Backspace') || hasText(target)) return
      event.preventDefault()
    }
    window.addEventListener('mousedown', handlePress, true)
    window.addEventListener('keydown', startPress, true)
    window.addEventListener('click', handleClick, true)
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('mousedown', handlePress, true)
      window.removeEventListener('keydown', startPress, true)
      window.removeEventListener('click', handleClick, true)
      window.removeEventListener('keydown', handleKey)
    }
  }, [])
}

const ARROWS = {
  left: '-left-[8px] border-b border-l',
  right: '-right-[8px] border-t border-r',
  top: '-top-[8px] border-t border-l',
  bottom: '-bottom-[8px] border-r border-b',
}

interface Props extends Handlers {
  label: string
  /** Has to stay the same object until something changes. */
  openItem: OpenItem
  /** Not saved yet, so only the calendar can show where it will be. */
  isNew?: boolean
  children: ReactNode
}

/**
 * An item beside its place in the calendar, or in the panel beside a day. It is not modal: the calendar
 * stays in use, and a click there closes this first.
 */
export function ItemView({ label, openItem, isNew = false, children, ...handlers }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const panel = useItemPanel()
  const place = usePopoverPlace(
    root,
    openItem.entryId,
    openItem.days?.first ?? null,
    panel === null,
    isNew,
  )
  useClosing(openItem.entryId, handlers)

  useLayoutEffect(() => {
    setOpenItem(openItem)
  }, [openItem])
  useLayoutEffect(
    () => () => {
      setOpenItem(null)
      window.setTimeout(() => {
        // Otherwise the calendar goes on, after its address has followed the item.
        if (!document.querySelector('[data-layout="mac"]')) takeNextAction()?.()
      })
    },
    [],
  )
  // Only when no field has taken it.
  useEffect(() => {
    if (!root.current?.contains(document.activeElement)) root.current?.focus({ preventScroll: true })
  }, [panel])

  // What had the focus can go away, such as a button that was pressed.
  const focused = useRef<Element | null>(null)
  useEffect(() => {
    const isLost = focused.current?.isConnected === false
    if (isLost && document.activeElement === document.body) {
      root.current?.focus({ preventScroll: true })
    }
  })

  const attributes = {
    [ITEM_VIEW]: '',
    ref: root,
    role: 'dialog',
    'aria-label': label,
    tabIndex: -1,
    onFocus: ({ target }: FocusEvent) => {
      focused.current = target
    },
  }
  if (panel) {
    return createPortal(
      <div
        {...attributes}
        data-place="panel"
        className="pointer-events-auto h-full overflow-y-auto px-2 pb-3 text-[13px] outline-none"
      >
        {children}
      </div>,
      panel,
    )
  }
  const { left = 0, top = 0, arrowSide = null, arrow = 0 } = place ?? {}
  const isBeside = arrowSide === 'left' || arrowSide === 'right'
  return (
    <div
      {...attributes}
      style={{ left, top }}
      className={`absolute flex max-h-[calc(100%-16px)] w-[298px] flex-col rounded-[13px] border border-mac-line-strong bg-mac-popover text-[13px] shadow-menu outline-none transition-opacity duration-150 ${place ? 'pointer-events-auto' : 'opacity-0'}`}
    >
      {arrowSide && (
        <span
          aria-hidden
          style={isBeside ? { top: arrow - 7 } : { left: arrow - 7 }}
          className={`absolute size-[14px] rotate-45 border-mac-line-strong bg-mac-popover ${ARROWS[arrowSide]}`}
        />
      )}
      <div className="relative min-h-0 overflow-y-auto rounded-[12px] p-[9px]">{children}</div>
    </div>
  )
}

/** Instead of an item that loads, or that is gone. */
export function MessagePopover({ children }: { children: ReactNode }) {
  const { close } = useLayer()
  const openItem = useMemo((): OpenItem => ({ ...NO_PLACE, isChanged: false }), [])
  return (
    <ItemView label="Details" openItem={openItem} onClose={close} onCancel={close}>
      <div className="pb-10">{children}</div>
    </ItemView>
  )
}
