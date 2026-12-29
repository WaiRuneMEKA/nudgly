import { formatMinutes, getDayLabel, getMinutes } from './dateNames.ts'
import { getLocalDate, getLocalMs } from './localTime.ts'

/** "Last notification Dec 29 at 20:42", or "Added Dec 24" for a device that did not get any. */
export function getDeviceLine(
  { createdAt, lastSuccessAt }: { createdAt: string; lastSuccessAt: string | null },
  now: Date,
  timezone: string,
): string {
  const getLabel = (moment: Date) =>
    getDayLabel(getLocalDate(moment, timezone), getLocalDate(now, timezone))
  if (lastSuccessAt === null) return `Added ${getLabel(new Date(createdAt))}`
  const last = new Date(lastSuccessAt)
  const time = formatMinutes(getMinutes(getLocalMs(last, timezone)))
  return `Last notification ${getLabel(last)} at ${time}`
}
