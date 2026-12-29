import { ChevronsUpDown } from 'lucide-react'
import { useEffect, useRef, type ComponentProps, type ReactNode } from 'react'
import { formatMediumDate } from '../../shared/dateNames'
import type { LocalDate } from '../../shared/localTime'
import { SPRING_MS } from '../../shared/motionCurves'
import type { MinuteStep } from '../../shared/timeWheel'
import { prefersReducedMotion } from '../lib/motion'
import { DatePicker } from './DatePicker'
import { usePicker } from './pickers'
import { Reveal } from './Reveal'
import { TimeWheel } from './TimeWheel'

/** Rows of a form with more space around them than the rows of Settings. */
export function FormGroup({
  footer,
  status,
  result,
  children,
}: {
  footer?: ReactNode
  /** A text below the rows that comes and goes, or null for a group that has none now */
  status?: string | null
  /** Below the status, for texts that are regions of their own */
  result?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="mb-[35px]">
      <div className="row-lines overflow-hidden rounded-[10px] bg-bg-row">{children}</div>
      {footer && <div className="px-4 pt-1.5 text-[13px] text-label-2">{footer}</div>}
      {/* Always mounted, because screen readers only announce changes of known regions. */}
      {status !== undefined && (
        <div role="status" className="px-4 text-[13px] text-label-2 not-empty:pt-1.5">
          {status}
        </div>
      )}
      {result}
    </div>
  )
}

const TEXT_FIELD = 'block w-full bg-transparent px-4 outline-none placeholder:text-label-3'

interface TextFieldProps extends ComponentProps<'input'> {
  label: string
  isHigh?: boolean
}

/** A text row. Its label is the placeholder, as on iOS. */
export function TextField({ label, isHigh, ...props }: TextFieldProps) {
  return (
    <div>
      <input
        aria-label={label}
        placeholder={label}
        autoComplete="off"
        enterKeyHint="done"
        {...props}
        className={`${TEXT_FIELD} ${isHigh ? 'h-[52px]' : 'h-11'}`}
      />
    </div>
  )
}

export function TextArea({ label, ...props }: ComponentProps<'textarea'> & { label: string }) {
  return (
    <div>
      <textarea
        aria-label={label}
        placeholder={label}
        {...props}
        className={`${TEXT_FIELD} h-[183px] resize-none py-3`}
      />
    </div>
  )
}

export function Switch(props: { label: string; isOn: boolean; onChange: (isOn: boolean) => void }) {
  const { label, isOn, onChange } = props
  return (
    <button
      type="button"
      role="switch"
      aria-checked={isOn}
      aria-label={label}
      onClick={() => {
        onChange(!isOn)
      }}
      className="flex h-11 shrink-0 items-center"
    >
      <span
        className={`block h-[31px] w-[51px] rounded-full p-0.5 transition-colors duration-250 ${isOn ? 'bg-switch-on' : 'bg-pill'}`}
      >
        <span
          className={`block size-[27px] rounded-full bg-on-accent shadow-sm transition-transform duration-300 ease-spring ${isOn ? 'translate-x-5' : ''}`}
        />
      </span>
    </button>
  )
}

export interface SelectOption {
  value: string
  label: string
}

interface SelectProps {
  label: string
  value: string
  options: readonly (SelectOption | { group: string; options: readonly SelectOption[] })[]
  onChange: (value: string) => void
  /** Before the text of the chosen option */
  mark?: ReactNode
  /** Instead of the text of the chosen option */
  text?: string | undefined
  disabled?: boolean
}

const renderOption = ({ value, label }: SelectOption) => (
  <option key={value} value={value}>
    {label}
  </option>
)

/** Opens the menu of the system. The real control lies over the row, which has the look of iOS. */
export function SelectRow(props: SelectProps) {
  const { label, value, options, onChange, mark, text, disabled } = props
  const all = options.flatMap((option) => ('group' in option ? option.options : option))
  return (
    <div className="relative flex h-[52px] items-center gap-3 pr-4 pl-4 has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-accent">
      <span aria-hidden className="shrink-0">
        {label}
      </span>
      <span
        aria-hidden
        className={`ml-auto flex min-w-0 items-center gap-1 text-label-2 ${disabled ? '' : '-mr-1'}`}
      >
        {mark}
        <span className="truncate">
          {text ?? all.find((option) => option.value === value)?.label ?? 'None'}
        </span>
        {!disabled && <ChevronsUpDown size={17} strokeWidth={2} className="shrink-0" />}
      </span>
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(event) => {
          onChange(event.target.value)
        }}
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0 disabled:cursor-default"
      >
        {options.map((option) =>
          'group' in option ? (
            <optgroup key={option.group} label={option.group}>
              {option.options.map(renderOption)}
            </optgroup>
          ) : (
            renderOption(option)
          ),
        )}
      </select>
    </div>
  )
}

interface PillProps {
  /** Such as "Starts, time: 09:00" */
  label: string
  text: string
  isOpen: boolean
  isWrong: boolean
  onPress: () => void
}

/** A value that opens its picker below the row. */
function Pill({ label, text, isOpen, isWrong, onPress }: PillProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={isOpen}
      aria-invalid={isWrong}
      onClick={onPress}
      className="press flex h-11 min-w-11 items-center"
    >
      <span
        className={`flex h-10 min-w-[70px] items-center justify-center rounded-[7px] bg-pill px-3 whitespace-nowrap tabular-nums transition-colors duration-200 ${isWrong ? 'line-through' : ''} ${isWrong || isOpen ? 'text-accent' : ''}`}
      >
        {text}
      </span>
    </button>
  )
}

/** Below a row, with a line above */
function PickerPanel({ isOpen, children }: { isOpen: boolean; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null)
  // The row can be at the bottom of the screen. It has its full height only when it has opened.
  useEffect(() => {
    if (!isOpen) return
    const timer = window.setTimeout(() => {
      panel.current?.scrollIntoView({
        block: 'nearest',
        behavior: prefersReducedMotion() ? 'instant' : 'smooth',
      })
    }, SPRING_MS)
    return () => {
      window.clearTimeout(timer)
    }
  }, [isOpen])
  return (
    <Reveal isOpen={isOpen}>
      <div
        ref={panel}
        className="relative scroll-mb-4 before:absolute before:top-0 before:right-0 before:left-4 before:hairline-t"
      >
        {children}
      </div>
    </Reveal>
  )
}

interface DateRowProps {
  label: string
  /** Null for a row without a date */
  date: LocalDate | null
  onDateChange?: (date: LocalDate) => void
  /** Such as "09:00". Null for a row without a time */
  time: string | null
  /** Returns the time that it became, which is another one when the clocks go forward. */
  onTimeChange?: (time: string) => string
  /** Of the minutes */
  step?: MinuteStep
  /** Instead of the label with "time" */
  timeLabel?: string
  isWrong?: boolean
  /** Next to the pills */
  children?: ReactNode
}

/** A row with a date, which opens the calendar below it, and a time, which opens the wheel. */
export function DateRow(props: DateRowProps) {
  const { label, date, onDateChange, time, onTimeChange, step, isWrong = false, children } = props
  const { timeLabel = `${label}, time` } = props
  const [open, toggle] = usePicker<'date' | 'time'>()
  return (
    <div>
      <div className="flex min-h-11 items-center gap-1 pr-4 pl-4">
        <span className="mr-auto pr-1">{label}</span>
        {date !== null && (
          <Pill
            label={`${label}: ${formatMediumDate(date)}`}
            text={formatMediumDate(date)}
            isOpen={open === 'date'}
            isWrong={isWrong}
            onPress={() => {
              toggle('date')
            }}
          />
        )}
        {time !== null && (
          <Pill
            label={`${timeLabel}: ${time}`}
            text={time}
            isOpen={open === 'time'}
            isWrong={isWrong}
            onPress={() => {
              toggle('time')
            }}
          />
        )}
        {children}
      </div>
      <PickerPanel isOpen={date !== null && open === 'date'}>
        {date !== null && onDateChange && (
          <DatePicker label={label} value={date} onChange={onDateChange} />
        )}
      </PickerPanel>
      <PickerPanel isOpen={time !== null && open === 'time'}>
        {time !== null && onTimeChange && (
          <TimeWheel
            label={timeLabel}
            value={time}
            onChange={onTimeChange}
            {...(step && { step })}
          />
        )}
      </PickerPanel>
    </div>
  )
}
