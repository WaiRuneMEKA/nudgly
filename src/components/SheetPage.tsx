import { ChevronLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

interface Props {
  title: string
  back?: { to: string; label: string }
  children: ReactNode
}

/** A full page that looks like an iOS sheet: grouped background, centered title and Done. */
export function SheetPage({ title, back, children }: Props) {
  return (
    <div className="flex h-full flex-col overflow-y-auto bg-bg-grouped">
      <header className="sticky top-0 z-10 shrink-0 bg-bg-grouped pt-safe-top pr-safe-right pl-safe-left">
        <div className="grid h-14 grid-cols-[1fr_auto_1fr] items-center">
          {back && (
            <Link
              to={back.to}
              className="flex h-11 items-center gap-0.5 justify-self-start pr-3 pl-1 text-accent"
            >
              <ChevronLeft aria-hidden size={28} strokeWidth={2} />
              {back.label}
            </Link>
          )}
          <h1 className="col-start-2 font-semibold">{title}</h1>
          <Link
            to="/"
            className="col-start-3 flex h-11 items-center justify-self-end px-4 font-semibold text-accent"
          >
            Done
          </Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-xl flex-1 pt-3 pr-safe-right pb-safe-bottom pl-safe-left">
        <div className="px-4">{children}</div>
      </main>
    </div>
  )
}
