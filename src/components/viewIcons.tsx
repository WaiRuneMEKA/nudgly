import type { ReactNode } from 'react'

export interface ViewIconProps {
  className?: string
}

/** Our own drawings of the calendar views, on a 28 by 24 grid. */
function ViewIcon({ className, children }: ViewIconProps & { children: ReactNode }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 28 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {children}
    </svg>
  )
}

const Dots = ({ x, ys }: { x: number; ys: number[] }) =>
  ys.map((y) => <circle key={y} cx={x} cy={y} r={1} fill="currentColor" stroke="none" />)

export const CompactIcon = (props: ViewIconProps) => (
  <ViewIcon {...props}>
    <rect x={1.5} y={7.75} width={25} height={8.5} rx={4.25} />
    <path d="M8 8v8M14 8v8M20 8v8" />
  </ViewIcon>
)

export const StackedIcon = (props: ViewIconProps) => (
  <ViewIcon {...props}>
    <rect x={2} y={2.5} width={24} height={7.75} rx={3.9} />
    <rect x={2} y={13.75} width={24} height={7.75} rx={3.9} />
  </ViewIcon>
)

export const DetailsIcon = (props: ViewIconProps) => (
  <ViewIcon {...props}>
    <rect x={2.75} y={2.5} width={22.5} height={7.75} rx={1.75} />
    <rect x={2.75} y={13.75} width={22.5} height={7.75} rx={1.75} />
    <path d="M6.75 6.4h14.5M6.75 17.6h6" />
  </ViewIcon>
)

export const MonthListIcon = (props: ViewIconProps) => (
  <ViewIcon {...props}>
    <rect x={5} y={2.5} width={20} height={10} rx={2.25} />
    <path d="M9.5 16.9h15.5M9.5 21.4h15.5" />
    <Dots x={5.6} ys={[16.9, 21.4]} />
  </ViewIcon>
)

export const SingleDayIcon = (props: ViewIconProps) => (
  <ViewIcon {...props}>
    <path d="M5.5 9.75V4.5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5.25M5.5 14.25v5.25a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5.25M3 12h23" />
    <Dots x={2} ys={[3, 7.5, 12, 16.5, 21]} />
  </ViewIcon>
)

export const MultiDayIcon = (props: ViewIconProps) => (
  <ViewIcon {...props}>
    <path d="M6 9.75V4.5a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v5.25M6 14.25v5.25a2 2 0 0 0 2 2h5a2 2 0 0 0 2-2v-5.25M25.5 2.5H21a2 2 0 0 0-2 2v5.25M25.5 21.5H21a2 2 0 0 1-2-2v-5.25M3 12h23" />
    <Dots x={2} ys={[3, 7.5, 12, 16.5, 21]} />
  </ViewIcon>
)

export const AgendaIcon = (props: ViewIconProps) => (
  <ViewIcon {...props}>
    <path d="M8.5 5h17M8.5 12h17M8.5 19h17" />
    <Dots x={4} ys={[5, 12, 19]} />
  </ViewIcon>
)
