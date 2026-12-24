const bangkokTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Bangkok',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** For example "09:05". */
export function formatBangkokTime(date: Date): string {
  return bangkokTime.format(date)
}
