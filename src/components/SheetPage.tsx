import { ChevronLeft } from 'lucide-react'
import { useState, type ReactNode } from 'react'

interface ButtonProps {
  children: ReactNode
  onClick?: () => void
  type?: 'button' | 'submit'
  isMain?: boolean
  disabled?: boolean
}

/** A button in the top or bottom bar of a sheet. */
export function SheetButton({ children, onClick, type = 'button', isMain, disabled }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`press flex h-11 min-w-11 items-center px-4 text-accent disabled:text-label-3 ${isMain ? 'font-semibold' : ''}`}
    >
      {children}
    </button>
  )
}

export function SheetBackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="press flex h-11 items-center pr-3 pl-1 text-accent">
      <ChevronLeft aria-hidden size={28} strokeWidth={2} />
      {label}
    </button>
  )
}

interface Props {
  title: string
  /** Buttons at both ends of the top bar */
  start?: ReactNode
  end?: ReactNode
  /** Between the top bar and what scrolls */
  message?: ReactNode
  /** The bar at the bottom */
  bottom?: ReactNode
  children: ReactNode
}

/** The content of a sheet, with a centered title as on iOS. */
export function SheetPage({ title, start, end, message, bottom, children }: Props) {
  const [isScrolled, setIsScrolled] = useState(false)
  return (
    <div className="flex h-full flex-col">
      <header
        className={`shrink-0 pr-safe-right pl-safe-left ${isScrolled ? 'hairline-b bg-sheet-bar' : ''}`}
      >
        <div className="grid h-14 grid-cols-[1fr_auto_1fr] items-center">
          <div className="justify-self-start">{start}</div>
          <h1 id="sheet-title" className="font-semibold">
            {title}
          </h1>
          <div className="justify-self-end">{end}</div>
        </div>
      </header>
      {message}
      <main
        onScroll={(event) => {
          setIsScrolled(event.currentTarget.scrollTop > 0)
        }}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-safe-right pl-safe-left"
      >
        <div className={`mx-auto max-w-xl px-4 pt-3 ${bottom ? 'pb-3' : 'pb-[calc(var(--safe-bottom)+12px)]'}`}>
          {children}
        </div>
      </main>
      {bottom && (
        <footer className="hairline-t shrink-0 bg-sheet-bar pr-safe-right pb-safe-bottom pl-safe-left">
          {bottom}
        </footer>
      )}
    </div>
  )
}
