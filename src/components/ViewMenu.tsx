import { Check } from 'lucide-react'
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import { prefersReducedMotion, startScene } from '../lib/motion'
import { useExitMotion } from '../lib/useExitMotion'
import type { ViewIconProps } from './viewIcons'

export interface ViewOption<View extends string> {
  view: View
  label: string
  icon: ComponentType<ViewIconProps>
  /** A thicker line before it, for a view of another kind */
  isApart?: boolean
}

interface Props<View extends string> {
  options: readonly ViewOption<View>[]
  selected: View
  onSelect: (view: View) => void
  /** For a page that replaces everything after a choice, so that the focus is not lost. */
  startsFocused?: boolean
}

const SMALL = { transform: 'scale(0.2)', opacity: 0 }
const FULL = { transform: 'scale(1)', opacity: 1 }
const EXIT = { keyframes: [FULL, SMALL], options: { duration: 250 } }

/** Grows out of its button, and goes back into it. */
function MenuPanel(props: ComponentProps<'ul'> & { ref: RefObject<HTMLUListElement | null> }) {
  const { ref } = props
  useExitMotion(ref, EXIT)
  useLayoutEffect(() => {
    if (!ref.current || prefersReducedMotion()) return
    const scene = startScene()
    scene.animate(ref.current, [SMALL, FULL], { duration: 350 })
    scene.play()
    return scene.finish
  }, [ref])
  return (
    <ul
      {...props}
      role="menu"
      aria-label="View"
      className="absolute top-11 -right-[11px] z-40 w-[min(250px,calc(100vw-125px))] origin-[calc(100%-33px)_-22px] animate-appear overflow-hidden rounded-[13px] bg-menu shadow-menu backdrop-blur-xl [&>*+*]:hairline-t"
    />
  )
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
        {current && (
          <current.icon
            className={`h-6 w-7 transition-opacity duration-200 ${isOpen ? 'opacity-30' : ''}`}
          />
        )}
      </button>
      {isOpen && (
        <MenuPanel ref={menu} id={id} onKeyDown={handleKey}>
          {options.map(({ view, label, icon: Icon, isApart }) => (
            <li
              key={view}
              role="none"
              className={isApart ? 'before:block before:h-2 before:bg-pressed' : ''}
            >
              <button
                type="button"
                role="menuitemradio"
                aria-checked={view === selected}
                tabIndex={-1}
                onClick={() => {
                  onSelect(view)
                  close()
                }}
                className="press-row flex h-11 w-full items-center gap-1.5 pr-4 pl-2 text-left"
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
        </MenuPanel>
      )}
    </div>
  )
}
