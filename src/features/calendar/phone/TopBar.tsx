import { ChevronLeft, Plus, Search } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { LocalDate } from '../../../../shared/localTime'
import { IconButton } from '../../../components/IconButton'
import { openKeyboard } from '../../../lib/openKeyboard'
import { getNewItemPath } from '../paths'

interface Props {
  back?: { to: string; label: string; name: string }
  /** The menu for the view, when the page has one. */
  menu?: ReactNode
  /** The day of a new item */
  date: LocalDate
}

/** The row of buttons at the top of every calendar page. */
export function TopBar({ back, menu, date }: Props) {
  return (
    <div className="flex h-11 items-center pr-1.5">
      {back && (
        <Link
          data-part="back"
          to={back.to}
          aria-label={back.name}
          className="press -ml-0.5 flex h-11 min-w-11 items-center pr-3 text-accent"
        >
          <ChevronLeft aria-hidden size={33} strokeWidth={1.9} />
          {back.label}
        </Link>
      )}
      <div className="ml-auto flex gap-[11px]">
        <div data-part="menu">{menu}</div>
        <IconButton icon={Search} label="Search" to="/search" onClick={openKeyboard} />
        <IconButton
          icon={Plus}
          label="Add"
          size={27}
          to={getNewItemPath(date)}
          onClick={openKeyboard}
        />
      </div>
    </div>
  )
}
