import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  fitsStep,
  getHour,
  getMinute,
  getNearestRow,
  getRowLook,
  ROW_HEIGHT,
  setHour,
  setMinute,
  toggleStep,
  typeDigit,
  VISIBLE_ROWS,
  wrap,
  type MinuteStep,
} from '../../shared/timeWheel'
import { prefersReducedMotion } from '../lib/motion'
import { useIsPickerLocked } from './pickers'

/** Rows that a strong flick does not reach the end of */
const ROW_COUNT = 600
const MIDDLE = ROW_COUNT / 2
/** How long nothing may move before the wheel counts as at rest. iOS 18 has no scrollend event. */
const REST_MS = 150
const DOUBLE_TAP_MS = 350
const TYPING_MS = 1000
const SLOTS = Array.from({ length: 2 * VISIBLE_ROWS + 1 }, (_, slot) => slot - VISIBLE_ROWS)

interface ColumnProps {
  label: string
  /** The numbers go from 0 in these steps up to the count. */
  value: number
  count: number
  step: number
  /** How far Page Up goes */
  page: number
  /** Returns the number that it became. */
  onChange: (value: number) => number
  isLocked: boolean
  /** Which side of the middle it is on */
  side: 'left' | 'right'
}

/** Puts a number in the middle at once, which ends every movement. */
function hold(element: Element, index: number, size: number) {
  const top = getNearestRow(MIDDLE, index, size) * ROW_HEIGHT
  if (Math.abs(element.scrollTop - top) >= 1) element.scrollTo({ top, behavior: 'instant' })
}

/**
 * Endless numbers on a cylinder. The browser scrolls an empty column of rows above them, which gives
 * the momentum of the system, and the numbers follow its position.
 */
function Column(props: ColumnProps) {
  const { label, value, count, step, page, onChange, isLocked, side } = props
  const scroller = useRef<HTMLDivElement>(null)
  const numbers = useRef<HTMLDivElement>(null)
  /** The number in the middle of the wheel */
  const shown = useRef(value)
  /** What the time has, also before React gives it back. At rest, the wheel shows it. */
  const chosen = useRef(value)
  const typed = useRef({ text: '', ms: 0 })
  /**
   * The number that it turns to by itself, until it rests. Others that it passes are not chosen. It
   * can also stop at one of them: Chromium goes too far when one smooth scroll replaces another.
   */
  const goal = useRef<number | null>(null)
  const isMoving = useRef(false)
  /** Waits from now on until it rests */
  const waitForRest = useRef<() => void>(null)
  const latest = useRef({ onChange, isLocked })
  const size = count / step

  useLayoutEffect(() => {
    latest.current = { onChange, isLocked }
  })

  const report = (next: number) => {
    shown.current = next
    chosen.current = latest.current.onChange(next)
    return chosen.current
  }

  useLayoutEffect(() => {
    const element = scroller.current
    const slots = [...(numbers.current?.children ?? [])] as HTMLElement[]
    if (!element) return
    let timer: number | undefined
    let isTouched = false

    const draw = () => {
      const position = element.scrollTop / ROW_HEIGHT
      const middle = Math.round(position)
      for (const [index, slot] of slots.entries()) {
        const row = middle + (SLOTS[index] ?? 0)
        const look = getRowLook(row - position)
        slot.style.visibility = look ? 'visible' : 'hidden'
        if (!look) continue
        slot.textContent = String(wrap(row, size) * step).padStart(2, '0')
        const zoom = row === middle ? 1 : 0.92
        slot.style.transform = `translateY(${look.y}px) scale(${zoom}, ${zoom * look.scaleY})`
        slot.style.opacity = String(row === middle ? 0.85 : look.opacity)
      }
      return wrap(middle, size) * step
    }
    /** Back to the middle of all rows, where the same number is. Nobody can see that. */
    const center = () => {
      if (isTouched && !latest.current.isLocked) return
      const row = Math.round(element.scrollTop / ROW_HEIGHT)
      const next = wrap(row, size) * step
      if (goal.current === null && !latest.current.isLocked && next !== shown.current) {
        // It has moved on, and the browser has not told yet.
        handleScroll()
        return
      }
      const index = chosen.current / step
      const isRight = next === chosen.current
      isMoving.current = false
      if (!isRight && goal.current === null && !prefersReducedMotion()) {
        // Turned to a time that does not exist, because the clocks go forward.
        goal.current = chosen.current
        const top = getNearestRow(row, index, size) * ROW_HEIGHT
        element.scrollTo({ top, behavior: 'smooth' })
        return
      }
      goal.current = null
      shown.current = chosen.current
      hold(element, index, size)
    }
    const waitToCenter = () => {
      isMoving.current = true
      window.clearTimeout(timer)
      timer = window.setTimeout(center, REST_MS)
    }
    waitForRest.current = waitToCenter
    const handleScroll = () => {
      if (latest.current.isLocked) hold(element, chosen.current / step, size)
      const next = draw()
      if (goal.current === null && !latest.current.isLocked && next !== shown.current) {
        shown.current = next
        chosen.current = latest.current.onChange(next)
      }
      waitToCenter()
    }
    const handleWheel = () => {
      goal.current = null
    }
    const handleTouch = (event: TouchEvent) => {
      if (!latest.current.isLocked) goal.current = null
      isTouched = event.touches.length > 0
      if (!isTouched) waitToCenter()
    }

    hold(element, chosen.current / step, size)
    draw()
    element.addEventListener('scroll', handleScroll, { passive: true })
    element.addEventListener('wheel', handleWheel, { passive: true })
    for (const type of ['touchstart', 'touchend', 'touchcancel'] as const) {
      element.addEventListener(type, handleTouch, { passive: true })
    }
    return () => {
      window.clearTimeout(timer)
      element.removeEventListener('scroll', handleScroll)
      element.removeEventListener('wheel', handleWheel)
      for (const type of ['touchstart', 'touchend', 'touchcancel'] as const) {
        element.removeEventListener(type, handleTouch)
      }
    }
  }, [size, step])

  // Also when the time is changed from elsewhere.
  useLayoutEffect(() => {
    chosen.current = value
    if (value === shown.current || isMoving.current) return
    shown.current = value
    if (scroller.current) hold(scroller.current, value / step, size)
  }, [value, step, size])

  useLayoutEffect(() => {
    if (!isLocked || !scroller.current) return
    goal.current = chosen.current
    hold(scroller.current, chosen.current / step, size)
    return () => {
      goal.current = null
    }
  }, [isLocked, step, size])

  const getRow = () => Math.round((scroller.current?.scrollTop ?? 0) / ROW_HEIGHT)
  /** Turns to the number that the time has now. */
  const turn = (from = getRow()) => {
    const element = scroller.current
    if (!element) return
    const top = getNearestRow(from, chosen.current / step, size) * ROW_HEIGHT
    const distance = Math.abs(top - element.scrollTop)
    goal.current = distance < 1 ? null : chosen.current
    shown.current = chosen.current
    element.scrollTo({
      top,
      behavior:
        distance > VISIBLE_ROWS * ROW_HEIGHT || prefersReducedMotion() ? 'instant' : 'smooth',
    })
    // The end of the last turn would end this one too, and a number on the way would be chosen.
    waitForRest.current?.()
  }
  const choose = (next: number, row?: number) => {
    if (next === chosen.current) return
    report(next)
    turn(row)
  }
  /** Goes on over times that do not exist, which would lead back to where it was. */
  const turnBy = (distance: number) => {
    const from = chosen.current
    let next = from
    do next = wrap(next + distance, count)
    while (next !== from && report(next) === from)
    turn()
  }

  const handleKey = (event: KeyboardEvent) => {
    if (/^\d$/.test(event.key)) {
      const { text, ms } = typed.current
      const isNew = event.timeStamp - ms > TYPING_MS
      const next = typeDigit(isNew ? '' : text, event.key, count - 1)
      typed.current = { text: next, ms: event.timeStamp }
      if (Number(next) % step === 0) choose(Number(next))
      return
    }
    const distance = { ArrowUp: step, ArrowDown: -step, PageUp: page, PageDown: -page }[event.key]
    const end = { Home: 0, End: count - step }[event.key]
    if (distance === undefined && end === undefined && event.key !== ' ') return
    // The browser would scroll, also with the space bar.
    event.preventDefault()
    if (distance !== undefined) turnBy(distance)
    if (end !== undefined) choose(end)
  }

  return (
    <div className="relative h-full flex-1">
      <div
        ref={numbers}
        aria-hidden
        className={`pointer-events-none absolute top-1/2 -mt-4 h-8 w-[75px] text-center text-[23px] leading-8 tabular-nums ${side === 'left' ? 'right-0' : 'left-0'}`}
      >
        {SLOTS.map((slot) => (
          <span key={slot} className="absolute inset-0" />
        ))}
      </div>
      <div
        ref={scroller}
        role="spinbutton"
        aria-label={label}
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={count - step}
        aria-valuetext={String(value).padStart(2, '0')}
        tabIndex={0}
        onKeyDown={handleKey}
        onClick={(event) => {
          // A tap on a number above or below turns to it.
          const box = event.currentTarget.getBoundingClientRect()
          const distance = event.clientY - box.top - box.height / 2
          const rows = SLOTS.findLast(
            (slot) => (getRowLook(slot - 0.5)?.y ?? -Infinity) <= distance,
          )
          const row = getRow() + (rows ?? 0)
          choose(wrap(row, size) * step, row)
        }}
        className={`no-scrollbar relative h-full touch-pan-y snap-y snap-mandatory overscroll-contain rounded-lg ${isLocked ? 'overflow-hidden' : 'overflow-y-scroll'}`}
      >
        <div className="py-[92px]">
          {Array.from({ length: ROW_COUNT }, (_, row) => (
            <div key={row} className="h-8 snap-center" />
          ))}
        </div>
      </div>
    </div>
  )
}

interface Props {
  label: string
  /** Such as "09:05" */
  value: string
  /** Returns the time that it became. */
  onChange: (time: string) => string
  /** The usual step of the minutes. A time between those steps starts with single minutes. */
  step?: MinuteStep
}

/** The hours and minutes of iOS. A double tap changes between steps of five minutes and of one. */
export function TimeWheel({ label, value, onChange, step: usualStep = 5 }: Props) {
  const [step, setStep] = useState<MinuteStep>(fitsStep(value, usualStep) ? usualStep : 1)
  // A time from elsewhere, such as the stored one after saving has failed, is never rounded.
  if (!fitsStep(value, step)) setStep(1)
  const isLocked = useIsPickerLocked()
  const lastTap = useRef(-Infinity)
  // Both columns can turn at the same time, faster than the form gives the new value back.
  const time = useRef(value)
  useLayoutEffect(() => {
    time.current = value
  }, [value])
  const change = (next: string) => {
    time.current = onChange(next)
    return time.current
  }

  return (
    <div
      role="group"
      aria-label={`${label}, wheel`}
      data-wheel
      inert={isLocked}
      onClick={(event) => {
        const isDouble = event.timeStamp - lastTap.current < DOUBLE_TAP_MS
        lastTap.current = isDouble ? -Infinity : event.timeStamp
        if (isDouble && usualStep === 5) setStep(toggleStep(value, step))
      }}
      className="relative flex h-[216px] overflow-hidden pr-2.5 select-none"
    >
      <div
        aria-hidden
        className="absolute inset-x-[9px] top-1/2 h-[34px] -translate-y-1/2 rounded-[8px] bg-wheel-band"
      />
      <Column
        label="Hours"
        value={getHour(value)}
        count={24}
        step={1}
        page={6}
        onChange={(hour) => {
          return getHour(change(setHour(time.current, hour)))
        }}
        isLocked={isLocked}
        side="left"
      />
      <Column
        // Other rows are other numbers.
        key={step}
        label="Minutes"
        value={getMinute(value)}
        count={60}
        step={step}
        page={15}
        onChange={(minute) => {
          return getMinute(change(setMinute(time.current, minute)))
        }}
        isLocked={isLocked}
        side="right"
      />
    </div>
  )
}
