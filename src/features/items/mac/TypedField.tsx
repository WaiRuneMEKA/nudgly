import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { formatMediumDate } from '../../../../shared/dateNames'
import type { LocalDate } from '../../../../shared/localTime'
import { parseTypedDate, parseTypedTime } from '../../../../shared/typedTimes'
import { isComposing } from '../../../lib/composition'
import { TurningMonth } from '../../calendar/mac/TurningMonth'
import { Input } from './fields'

/** Minutes for one press of an arrow key, as in the calendar */
export const TIME_STEP = 15

interface TypedFieldProps {
  /** Also names the text while it is not a value yet */
  label: string
  /** What the field shows */
  text: string
  /** Null when the text means nothing */
  parse: (text: string) => string | null
  /** What is wrong then */
  problem: string
  onCommit: (value: string) => void
  /** Up and down change the value that is typed so far. */
  onStep: (value: string | null, direction: 1 | -1) => void
  setOpenText: (label: string, problem: string | null) => void
  isWrong?: boolean | undefined
  className: string
  /** Rises when what was typed does not matter any more */
  resetCount?: number
  onOpen?: () => void
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void
}

/**
 * A value that is typed as text. It counts when the field is left, and a text that is no value stays
 * there. The form is not saved with it.
 */
function TypedField(props: TypedFieldProps) {
  const { label, text, parse, problem, onCommit, onStep, setOpenText, isWrong, className } = props
  const [typed, setTyped] = useState<string | null>(null)
  const [hasFailed, setHasFailed] = useState(false)
  const [resetCount, setResetCount] = useState(props.resetCount)
  if (resetCount !== props.resetCount) {
    setResetCount(props.resetCount)
    setTyped(null)
    setHasFailed(false)
  }

  // The value can change with the field before this one, whose text counts when this one gets the focus.
  // What is typed then still replaces all of it.
  const input = useRef<HTMLInputElement>(null)
  const isTyped = typed !== null
  useLayoutEffect(() => {
    if (!isTyped && document.activeElement === input.current) input.current?.select()
  }, [text, isTyped])

  const clear = () => {
    setTyped(null)
    setHasFailed(false)
    setOpenText(label, null)
  }
  const commit = () => {
    if (typed === null) return
    if (typed === text) {
      clear()
      return
    }
    const value = parse(typed)
    if (value === null) {
      setHasFailed(true)
      setOpenText(label, problem)
      return
    }
    clear()
    onCommit(value)
  }
  // The other layout has other fields, and nobody leaves this one before that.
  const latestCommit = useRef(commit)
  useLayoutEffect(() => {
    latestCommit.current = commit
  })
  useLayoutEffect(
    () => () => {
      latestCommit.current()
      setOpenText(label, null)
    },
    [label, setOpenText],
  )
  const isMarked = hasFailed || isWrong === true
  return (
    <Input
      ref={input}
      aria-label={label}
      aria-invalid={isMarked || undefined}
      value={typed ?? text}
      onChange={(event) => {
        setTyped(event.target.value)
        setHasFailed(false)
        setOpenText(label, '')
      }}
      onFocus={(event) => {
        event.target.select()
        props.onOpen?.()
      }}
      onClick={props.onOpen}
      onBlur={commit}
      onKeyDown={(event) => {
        if (isComposing(event.nativeEvent)) return
        props.onKeyDown?.(event)
        if (event.defaultPrevented) return
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault()
          const value = typed === null ? null : parse(typed)
          clear()
          onStep(value, event.key === 'ArrowUp' ? 1 : -1)
        } else if (event.key === 'Escape' && typed !== null) {
          // Only this text goes back.
          event.preventDefault()
          clear()
        }
      }}
      className={`rounded-[4px] px-1 leading-[22px] tabular-nums focus:bg-control ${isMarked ? 'text-accent' : ''} ${className}`}
    />
  )
}

interface TimeFieldProps {
  label: string
  time: string
  onChange: (time: string) => void
  onStep: (time: string, direction: 1 | -1) => void
  setOpenText: TypedFieldProps['setOpenText']
  isWrong?: boolean
}

export function TimeField({ label, time, onChange, onStep, setOpenText, isWrong }: TimeFieldProps) {
  return (
    <TypedField
      label={label}
      text={time}
      parse={parseTypedTime}
      problem="Type a time such as 9:30 or 14:00."
      onCommit={onChange}
      onStep={(value, direction) => {
        onStep(value ?? time, direction)
      }}
      setOpenText={setOpenText}
      isWrong={isWrong}
      className="w-12 pointer-coarse:w-15"
    />
  )
}

interface DateFieldProps {
  label: string
  date: LocalDate
  today: LocalDate
  onChange: (date: LocalDate) => void
  onStep: (date: LocalDate, direction: 1 | -1) => void
  setOpenText: TypedFieldProps['setOpenText']
  isWrong?: boolean
  /** The time beside the date */
  children?: ReactNode
}

/** A date to type, with a small month below it while the field is used. */
export function DateField(props: DateFieldProps) {
  const { label, date, today, onChange, onStep, setOpenText, isWrong, children } = props
  const [isOpen, setIsOpen] = useState(false)
  const [choiceCount, setChoiceCount] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  return (
    <div
      ref={root}
      className="contents"
      onBlur={({ relatedTarget }) => {
        if (!root.current?.contains(relatedTarget)) setIsOpen(false)
      }}
    >
      <TypedField
        label={label}
        text={formatMediumDate(date)}
        parse={(text) => parseTypedDate(text, date)}
        problem="Type a date such as Dec 31 or 12/31/2026."
        onCommit={onChange}
        onStep={(value, direction) => {
          onStep(value ?? date, direction)
        }}
        setOpenText={setOpenText}
        isWrong={isWrong}
        className="w-24 pointer-coarse:w-29"
        resetCount={choiceCount}
        onOpen={() => {
          setIsOpen(true)
        }}
        onKeyDown={(event) => {
          if (!isOpen || (event.key !== 'Tab' && event.key !== 'Escape')) return
          // The next field comes after this one, not all the days.
          flushSync(() => {
            setIsOpen(false)
          })
          if (event.key === 'Escape') event.preventDefault()
        }}
      />
      {children}
      {isOpen && (
        <div
          // The field keeps the focus. Safari gives a button none, and the month would close.
          onMouseDown={(event) => {
            event.preventDefault()
          }}
          className="w-full max-w-49 pt-1.5 pb-2"
        >
          <TurningMonth
            date={date}
            today={today}
            onSelect={(day) => {
              setIsOpen(false)
              setChoiceCount((count) => count + 1)
              setOpenText(label, null)
              onChange(day)
            }}
            size="panel"
          />
        </div>
      )}
    </div>
  )
}
