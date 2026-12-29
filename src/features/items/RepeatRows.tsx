import type { LocalDate } from '../../../shared/localTime'
import {
  chooseRepeat,
  getSkippedNote,
  isStartWeekday,
  isWeekly,
  REPEAT_CHOICES,
  REPEAT_END_CHOICES,
  REPEAT_WEEKDAYS,
  setRepeatEnd,
  setRepeatUntil,
  toggleWeekday,
  type Repeat,
  type RepeatChoice,
} from '../../../shared/repeatChoices'
import { DateRow, FormGroup, SelectRow } from '../../components/FormRows'
import { Reveal } from '../../components/Reveal'

interface Props {
  repeat: Repeat
  startDate: LocalDate
  canRepeat: boolean
  /** What is wrong with the end */
  error: string | undefined
  onChange: (repeat: Repeat) => void
}

function WeekdayRow({ repeat, startDate, onChange }: Pick<Props, 'repeat' | 'startDate' | 'onChange'>) {
  return (
    <div role="group" aria-label="Repeat on" className="grid grid-cols-7 px-2">
      {REPEAT_WEEKDAYS.map(({ code, name, letter }) => {
        const isChosen = repeat.weekdays.includes(code)
        const isStart = isStartWeekday(code, startDate)
        return (
          <button
            key={code}
            type="button"
            aria-label={name}
            aria-pressed={isChosen}
            // It can still be found, so that a screen reader reads all the chosen days.
            aria-disabled={isStart}
            onClick={() => {
              onChange(toggleWeekday(repeat, code, startDate))
            }}
            className={`flex h-[52px] items-center justify-center ${isStart ? 'cursor-default' : 'press'}`}
          >
            <span
              className={`flex size-9 items-center justify-center rounded-full transition-colors duration-200 ${isChosen ? 'bg-accent font-semibold text-on-accent' : 'bg-pill'}`}
            >
              {letter}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** How often an item repeats, on which weekdays, and until when. */
export function RepeatRows({ repeat, startDate, canRepeat, error, onChange }: Props) {
  const { choice, until } = repeat
  const note = getSkippedNote(choice, startDate)
  return (
    <FormGroup
      footer={
        error === undefined ? (
          note
        ) : (
          <span role="alert" className="text-accent">
            {error}
          </span>
        )
      }
    >
      <SelectRow
        label="Repeat"
        value={choice}
        options={REPEAT_CHOICES}
        disabled={!canRepeat}
        onChange={(value) => {
          onChange(chooseRepeat(repeat, value as RepeatChoice, startDate))
        }}
      />
      <Reveal isOpen={isWeekly(repeat)}>
        <WeekdayRow repeat={repeat} startDate={startDate} onChange={onChange} />
      </Reveal>
      <Reveal isOpen={choice !== 'never'}>
        <SelectRow
          label="End Repeat"
          value={until === null ? 'never' : 'date'}
          options={REPEAT_END_CHOICES}
          onChange={(value) => {
            onChange(setRepeatEnd(repeat, value === 'date', startDate))
          }}
        />
      </Reveal>
      <Reveal isOpen={until !== null}>
        {until !== null && (
          <DateRow
            label="End Date"
            date={until}
            time={null}
            isWrong={error !== undefined}
            onDateChange={(date) => {
              onChange(setRepeatUntil(repeat, date))
            }}
          />
        )}
      </Reveal>
    </FormGroup>
  )
}
