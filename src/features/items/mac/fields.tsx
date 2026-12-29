import { ChevronsUpDown } from 'lucide-react'
import { useId, type ComponentProps, type ReactNode } from 'react'
import type { SelectOption } from '../../../components/FormRows'

/** Below 16 px, iOS zooms in on a field. An iPad can have this layout too. */
export const FIELD_TEXT = 'pointer-coarse:text-[16px]'

export function Group({ children }: { children: ReactNode }) {
  return <div className="mt-2.5 rounded-[10px] bg-mac-field px-2.5 first:mt-0">{children}</div>
}

/** A label at the left, such as "Starts:", and its values. */
export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[26px] items-start">
      <span aria-hidden className="w-21 shrink-0 pr-1.5 text-right leading-[26px] whitespace-nowrap text-label-2">
        {label}:
      </span>
      <div className="flex min-h-[26px] min-w-0 flex-1 flex-wrap items-center gap-x-1.5">
        {children}
      </div>
    </div>
  )
}

export function Input({ className = '', ...props }: ComponentProps<'input'>) {
  return (
    <input
      type="text"
      autoComplete="off"
      {...props}
      className={`min-w-0 bg-transparent outline-none placeholder:text-label-3 ${FIELD_TEXT} ${className}`}
    />
  )
}

export function Checkbox({
  label,
  isOn,
  onChange,
}: {
  label: string
  isOn: boolean
  onChange: (isOn: boolean) => void
}) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={isOn}
      onChange={(event) => {
        onChange(event.target.checked)
      }}
      className="size-3.5 accent-accent"
    />
  )
}

type Options = readonly (SelectOption | { group: string; options: readonly SelectOption[] })[]

interface SelectProps {
  label: string
  value: string
  options: Options
  onChange: (value: string) => void
  /** Instead of the name of the chosen option */
  children?: ReactNode
  hasButton?: boolean
  disabled?: boolean
}

const renderOption = ({ value, label }: SelectOption) => (
  <option key={value} value={value}>
    {label}
  </option>
)

/** A native menu below our own text, which looks the same everywhere. */
export function Select({
  label,
  value,
  options,
  onChange,
  children,
  hasButton,
  disabled,
}: SelectProps) {
  const all = options.flatMap((option) => ('group' in option ? option.options : option))
  return (
    <span
      className={`relative flex min-w-0 items-center gap-1 rounded-[5px] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${hasButton ? 'h-[22px] shrink-0 bg-control px-1.5' : 'min-h-[26px] px-1'} ${disabled ? 'text-label-3' : ''}`}
    >
      <span aria-hidden className="flex min-w-0 items-center">
        {children ?? (
          <span className="truncate">{all.find((option) => option.value === value)?.label}</span>
        )}
      </span>
      {hasButton && (
        <ChevronsUpDown aria-hidden size={12} strokeWidth={2.2} className="shrink-0 text-label-2" />
      )}
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(event) => {
          onChange(event.target.value)
        }}
        className={`absolute inset-0 h-full w-full appearance-none opacity-0 ${FIELD_TEXT}`}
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
    </span>
  )
}

/** The compact line with the date. A click opens the fields below it. */
export function DateSummary({
  date,
  time,
  repeat,
  onOpen,
}: {
  date: string
  time: string
  /** Null when it does not repeat */
  repeat: string | null
  onOpen: () => void
}) {
  const id = useId()
  return (
    <button
      type="button"
      aria-expanded={false}
      aria-label={`Date and time: ${[date, time, repeat].filter(Boolean).join(', ')}`}
      aria-describedby={id}
      onClick={onOpen}
      className="-mx-2.5 flex min-h-[34px] w-[calc(100%+20px)] flex-wrap items-center gap-x-2 rounded-[10px] px-2.5 py-1.5 text-left"
    >
      <span>{date}</span>
      {time !== '' && <span className="tabular-nums in-data-[place=panel]:ml-auto">{time}</span>}
      {repeat !== null && <span className="w-full pt-0.5 text-label-2">{repeat}</span>}
      <span id={id} hidden>
        Opens the fields for the date, the time, repeating and the alerts
      </span>
    </button>
  )
}
