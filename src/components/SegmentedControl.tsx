interface Props {
  label: string
  options: readonly string[]
  selected: string
  /** "touch" keeps the look of the iOS control but gives each segment a 44px high target. */
  size: 'touch' | 'compact'
}

/** Segmented control. Disabled until the views behind it exist. */
export function SegmentedControl({ label, options, selected, size }: Props) {
  const isTouch = size === 'touch'
  return (
    <div
      role="group"
      aria-label={label}
      className={`relative flex ${isTouch ? 'h-11 text-[13px]' : 'h-7 text-[13px]'}`}
    >
      <div
        className={`absolute inset-x-0 bg-control ${isTouch ? 'inset-y-1.5 rounded-[9px]' : 'inset-y-0 rounded-md'}`}
      />
      {options.map((option) => (
        <button
          key={option}
          type="button"
          disabled
          aria-pressed={option === selected}
          className={`relative flex flex-1 items-center justify-center px-0.5 ${isTouch ? 'min-w-11' : 'min-w-15'}`}
        >
          <span
            className={`flex w-full items-center justify-center ${isTouch ? 'h-7 rounded-[7px]' : 'h-6 rounded-[5px]'} ${option === selected ? 'bg-control-selected font-semibold' : ''}`}
          >
            {option}
          </span>
        </button>
      ))}
    </div>
  )
}
