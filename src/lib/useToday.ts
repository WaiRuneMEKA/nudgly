import { useEffect, useState } from 'react'

const MAX_DELAY_MS = 60_000

/** Milliseconds until the next local midnight. Days are not always 24 hours long. */
function untilMidnight(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime()
}

/** The current date. Changes at local midnight and is refreshed on return to the foreground. */
export function useToday(): Date {
  const [today, setToday] = useState(() => new Date())

  useEffect(() => {
    let timer: number

    const schedule = () => {
      // Timers stand still while the computer sleeps, so never wait for the whole day at once.
      const delay = Math.min(untilMidnight(new Date()), MAX_DELAY_MS)
      timer = window.setTimeout(() => {
        const now = new Date()
        setToday((previous) => (previous.toDateString() === now.toDateString() ? previous : now))
        schedule()
      }, delay)
    }
    const refresh = () => {
      if (document.visibilityState === 'visible') setToday(new Date())
    }

    schedule()
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  return today
}
