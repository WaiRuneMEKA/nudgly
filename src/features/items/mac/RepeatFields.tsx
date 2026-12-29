import { addDays, getLocalDate } from '../../../../shared/localTime'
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
  type RepeatChoice,
} from '../../../../shared/repeatChoices'
import type { ItemFormState } from '../useItemForm'
import { Row, Select } from './fields'
import { DateField } from './TypedField'

function Weekdays({ form }: { form: ItemFormState }) {
  const { repeat, changeRepeat, schedule } = form
  const { startDate } = schedule
  return (
    <div role="group" aria-label="Repeat on" className="flex w-full max-w-49 justify-between py-0.5">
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
              changeRepeat(toggleWeekday(repeat, code, startDate))
            }}
            className={`flex size-[22px] items-center justify-center rounded-full text-[11px] font-medium ${isChosen ? 'bg-accent text-on-accent' : 'bg-control'}`}
          >
            {letter}
          </button>
        )
      })}
    </div>
  )
}

/** How often an item repeats, on which weekdays, and until when. */
export function RepeatFields({ form }: { form: ItemFormState }) {
  const { repeat, changeRepeat, canRepeat, schedule, context, setOpenText, formState } = form
  const { choice, until } = repeat
  const { startDate } = schedule
  const note = getSkippedNote(choice, startDate)
  return (
    <>
      <Row label="Repeat">
        <Select
          label="Repeat"
          value={choice}
          options={REPEAT_CHOICES}
          disabled={!canRepeat}
          onChange={(value) => {
            changeRepeat(chooseRepeat(repeat, value as RepeatChoice, startDate))
          }}
        />
        {isWeekly(repeat) && <Weekdays form={form} />}
        {note !== null && <p className="w-full px-1 pb-1 text-[12px] leading-4 text-label-2">{note}</p>}
      </Row>
      {choice !== 'never' && (
        <Row label="End Repeat">
          <Select
            label="End Repeat"
            value={until === null ? 'never' : 'date'}
            options={REPEAT_END_CHOICES}
            onChange={(value) => {
              changeRepeat(setRepeatEnd(repeat, value === 'date', startDate))
            }}
          />
          {until !== null && (
            <DateField
              label="End Repeat date"
              date={until}
              today={getLocalDate(context.now, context.timezone)}
              onChange={(date) => {
                changeRepeat(setRepeatUntil(repeat, date))
              }}
              onStep={(date, direction) => {
                changeRepeat(setRepeatUntil(repeat, addDays(date, direction)))
              }}
              setOpenText={setOpenText}
              isWrong={formState.errors.repeat !== undefined}
            />
          )}
        </Row>
      )}
    </>
  )
}
