import { ArrowUpDown, ChevronLeft, Plus } from 'lucide-react'
import { Link } from 'react-router'
import { IconButton } from '../../components/IconButton'
import { SegmentedControl } from '../../components/SegmentedControl'

const LISTS = ['To Do', 'Completed'] as const

export function TasksPage() {
  return (
    <div className="flex h-full flex-col overflow-y-auto bg-bg">
      <header className="sticky top-0 z-10 shrink-0 bg-bar pt-bar-top pr-safe-right pl-safe-left backdrop-blur-xl">
        <div className="flex h-11 items-center justify-between pr-1.5">
          <Link to="/" className="-ml-0.5 flex h-11 items-center pr-3 text-accent">
            <ChevronLeft aria-hidden size={33} strokeWidth={1.9} />
            Calendar
          </Link>
          <div className="flex gap-[11px]">
            <IconButton icon={ArrowUpDown} label="Sort and filter" />
            <IconButton icon={Plus} label="Add task" size={27} />
          </div>
        </div>
        <div className="hairline-b px-5 pt-1 pb-1.5">
          <h1 className="text-[34px] leading-[41px] font-bold tracking-[-0.4px]">Tasks</h1>
          <div className="max-w-sm">
            <SegmentedControl label="Show" options={LISTS} selected="To Do" size="touch" />
          </div>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center pb-safe-bottom">
        <p className="text-[20px] text-label-2">No Tasks</p>
      </main>
    </div>
  )
}
