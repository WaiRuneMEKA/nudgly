import { ChevronsUpDown } from 'lucide-react'
import { useState, type ComponentProps, type ReactNode } from 'react'
import { formatMediumDate, formatMinutes, parseClock } from '../../shared/dateNames'
import type { LocalDate } from '../../shared/localTime'
import { DatePicker } from './DatePicker'

/** Rows of a form with more space around them than the rows of Settings. */
export function FormGroup({ footer, children }: { footer?: ReactNode; children: ReactNode }) {
  return (
    <div className="mb-[35px]">
      <div className="row-lines overflow-hidden rounded-[10px] bg-bg-row">{children}</div>
      {footer && <div className="px-4 pt-1.5 text-[13px] text-label-2">{footer}</div>}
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
        className={`block h-[31px] w-[51px] rounded-full p-0.5 transition-colors ${isOn ? 'bg-switch-on' : 'bg-pill'}`}
      >
        <span
          className={`block size-[27px] rounded-full bg-on-accent shadow-sm transition-transform ${isOn ? 'translate-x-5' : ''}`}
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

const PILL =
  'relative flex h-10 items-center justify-center rounded-[7px] bg-pill px-3 whitespace-nowrap'

interface TimePillProps {
  label: string
  /** Such as "09:00" */
  value: string
  onChange: (value: string) => void
  isWrong?: boolean
}

/** Shows our own text, and opens the time picker of the system. */
export function TimePill({ label, value, onChange, isWrong }: TimePillProps) {
  return (
    <span
      className={`${PILL} min-w-[70px] tabular-nums has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent`}
    >
      <span aria-hidden className={isWrong ? 'text-accent line-through' : ''}>
        {formatMinutes(parseClock(value))}
      </span>
      <input
        type="time"
        aria-label={label}
        aria-invalid={isWrong}
        value={value}
        onChange={(event) => {
          // Empty while a part of it is being typed, or after Reset in the picker of iOS.
          if (event.target.value !== '') onChange(event.target.value.slice(0, 5))
        }}
        onClick={(event) => {
          // iOS opens its picker itself. With a mouse, only the hidden icon would.
          if (window.matchMedia('(pointer: fine)').matches) event.currentTarget.showPicker()
        }}
        className="absolute -inset-y-0.5 inset-x-0 h-11 w-full cursor-pointer opacity-0"
      />
    </span>
  )
}

interface DateRowProps {
  label: string
  date: LocalDate
  onDateChange: (date: LocalDate) => void
  /** Null for a row without a time */
  time: string | null
  onTimeChange?: (time: string) => void
  isWrong?: boolean
  /** Next to the pills */
  children?: ReactNode
  /** Without it, only the label and the children show. */
  hasDate?: boolean
}

/** A row with a date, which opens the calendar below it, and a time. */
export function DateRow(props: DateRowProps) {
  const { label, date, onDateChange, time, onTimeChange, isWrong, children, hasDate = true } = props
  const [isOpen, setIsOpen] = useState(false)
  return (
    <div>
      <div className="flex min-h-11 items-center gap-1 pr-4 pl-4">
        <span className="mr-auto pr-1">{label}</span>
        {hasDate && (
          <button
            type="button"
            aria-label={`${label}: ${formatMediumDate(date)}`}
            aria-expanded={isOpen}
            aria-invalid={isWrong}
            onClick={() => {
              setIsOpen(!isOpen)
            }}
            className="flex h-11 items-center"
          >
            <span
              className={`${PILL} ${isWrong ? 'text-accent line-through' : ''} ${isOpen ? 'text-accent' : ''}`}
            >
              {formatMediumDate(date)}
            </span>
          </button>
        )}
        {hasDate && time !== null && onTimeChange && (
          <TimePill
            label={`${label}, time`}
            value={time}
            onChange={onTimeChange}
            isWrong={isWrong ?? false}
          />
        )}
        {children}
      </div>
      {hasDate && isOpen && (
        <div className="relative before:absolute before:top-0 before:right-0 before:left-4 before:hairline-t">
          <DatePicker label={label} value={date} onChange={onDateChange} />
        </div>
      )}
    </div>
  )
}
