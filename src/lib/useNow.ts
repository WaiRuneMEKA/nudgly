import { useEffect, useState } from 'react'

const MINUTE_MS = 60_000

/** The current time, for showing. Changes with every minute and on return to the foreground. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    let timer: number
    const schedule = () => {
      timer = window.setTimeout(
        () => {
          setNow(new Date())
          schedule()
        },
        MINUTE_MS - (Date.now() % MINUTE_MS),
      )
    }
    const refresh = () => {
      if (document.visibilityState === 'visible') setNow(new Date())
    }

    schedule()
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  return now
}
