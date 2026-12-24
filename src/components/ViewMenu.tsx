import { Check } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ComponentType, type KeyboardEvent } from 'react'
import type { ViewIconProps } from './viewIcons'

export interface ViewOption<View extends string> {
  view: View
  label: string
  icon: ComponentType<ViewIconProps>
}

interface Props<View extends string> {
  options: readonly ViewOption<View>[]
  selected: View
  onSelect: (view: View) => void
  /** For a page that replaces everything after a choice, so that the focus is not lost. */
  startsFocused?: boolean
}

/** The button that shows the current view, and its menu, as in the iOS calendar. */
export function ViewMenu<View extends string>({
  options,
  selected,
  onSelect,
  startsFocused,
}: Props<View>) {
  const [isOpen, setIsOpen] = useState(false)
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLUListElement>(null)
  const current = options.find(({ view }) => view === selected)

  const getItems = () => [
    ...(menu.current?.querySelectorAll<HTMLElement>('[role=menuitemradio]') ?? []),
  ]
  const close = () => {
    setIsOpen(false)
    button.current?.focus({ preventScroll: true })
  }

  // Not autoFocus, which scrolls the page that the button is in.
  useEffect(() => {
    if (startsFocused) button.current?.focus({ preventScroll: true })
  }, [startsFocused])

  useEffect(() => {
    if (!isOpen) return
    menu.current?.querySelector<HTMLElement>('[aria-checked=true]')?.focus()
    const handlePointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setIsOpen(false)
    }
    document.addEventListener('pointerdown', handlePointer)
    return () => {
      document.removeEventListener('pointerdown', handlePointer)
    }
  }, [isOpen])

  const handleKey = (event: KeyboardEvent) => {
    const items = getItems()
    const index = items.findIndex((item) => item === document.activeElement)
    const next = {
      ArrowDown: (index + 1) % items.length,
      ArrowUp: (index - 1 + items.length) % items.length,
      Home: 0,
      End: items.length - 1,
    }[event.key]
    if (next !== undefined) {
      event.preventDefault()
      items[next]?.focus()
    } else if (event.key === 'Escape') {
      close()
    } else if (event.key === 'Tab') {
      setIsOpen(false)
    }
  }

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-label={`View: ${current?.label ?? ''}`}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? id : undefined}
        onClick={() => {
          setIsOpen(!isOpen)
        }}
        className="flex size-11 items-center justify-center text-accent"
      >
        {current && <current.icon className="h-6 w-7" />}
      </button>
      {isOpen && (
        <ul
          ref={menu}
          id={id}
          role="menu"
          aria-label="View"
          onKeyDown={handleKey}
          className="absolute top-11 -right-24 z-40 w-56 overflow-hidden rounded-[13px] bg-menu shadow-menu backdrop-blur-xl [&>*+*]:hairline-t"
        >
          {options.map(({ view, label, icon: Icon }) => (
            <li key={view} role="none">
              <button
                type="button"
                role="menuitemradio"
                aria-checked={view === selected}
                tabIndex={-1}
                onClick={() => {
                  onSelect(view)
                  close()
                }}
                className="flex h-11 w-full items-center gap-1.5 pr-4 pl-2 text-left"
              >
                <Check
                  aria-hidden
                  size={17}
                  strokeWidth={2.5}
                  className={view === selected ? '' : 'invisible'}
                />
                <span className="flex-1">{label}</span>
                <Icon className="h-5 w-6" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
