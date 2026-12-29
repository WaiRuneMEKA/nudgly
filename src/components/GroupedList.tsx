import { ChevronRight } from 'lucide-react'
import type { MouseEvent, ReactNode, Ref } from 'react'
import { Link } from 'react-router'

interface GroupProps {
  title?: string
  /** For a title that gets the focus when what had it is gone */
  titleRef?: Ref<HTMLHeadingElement>
  footer?: ReactNode
  children: ReactNode
}

/** A group of rows on --bg-grouped, like in the iOS Settings app. */
export function Group({ title, titleRef, footer, children }: GroupProps) {
  return (
    <section className="mb-7">
      {title && (
        <h2
          ref={titleRef}
          tabIndex={titleRef ? -1 : undefined}
          className="px-4 pb-1.5 text-[13px] text-label-2 uppercase outline-none"
        >
          {title}
        </h2>
      )}
      <div className="overflow-hidden rounded-[10px] bg-bg-row row-lines">{children}</div>
      {footer && <div className="px-4 pt-1.5 text-[13px] text-label-2">{footer}</div>}
    </section>
  )
}

const ROW = 'flex min-h-11 w-full items-center px-4 py-2 text-left'

export function TextRow({ children }: { children: ReactNode }) {
  return <div className={`${ROW} justify-between gap-3`}>{children}</div>
}

export function LinkRow(props: { to: string; state?: unknown; children: ReactNode }) {
  const { to, state, children } = props
  return (
    <Link to={to} state={state} className={`press-row ${ROW} justify-between`}>
      {children}
      <ChevronRight aria-hidden size={18} strokeWidth={2.25} className="text-label-2" />
    </Link>
  )
}

interface ButtonRowProps {
  type?: 'button' | 'submit'
  disabled?: boolean
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void
  children: ReactNode
}

export function ButtonRow({ type = 'button', disabled, onClick, children }: ButtonRowProps) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`press-row ${ROW} text-accent disabled:text-label-2`}
    >
      {children}
    </button>
  )
}
