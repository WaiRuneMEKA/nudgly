import { useId, useState, type SyntheticEvent } from 'react'
import { ButtonRow, Group } from '../../components/GroupedList'
import type { LogInError, Session } from './session'

const ERRORS: Record<LogInError, string> = {
  'wrong-credentials': 'The email or password is incorrect.',
  'too-many-attempts': 'Too many attempts. Wait a few minutes and try again.',
  unreachable: 'The server cannot be reached. Check your connection and try again.',
  unknown: 'Logging in failed. Try again.',
}

const INPUT =
  'min-h-11 min-w-0 flex-1 bg-transparent pr-4 text-[17px] outline-none placeholder:text-label-2'
const FIELD =
  'flex items-center pl-4 focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-accent'

export function LoginPage({ session }: { session: Session }) {
  const [isBusy, setIsBusy] = useState(false)
  const [error, setError] = useState<LogInError | null>(null)
  const errorId = useId()

  async function logIn(form: HTMLFormElement) {
    const data = new FormData(form)
    const read = (name: string) => {
      const value = data.get(name)
      return typeof value === 'string' ? value : ''
    }
    setIsBusy(true)
    setError(null)
    // On success the app replaces this page.
    setError(await session.logIn(read('email').trim(), read('password')))
    setIsBusy(false)
  }

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault()
    void logIn(event.currentTarget)
  }

  const describedBy = error ? { 'aria-invalid': true, 'aria-describedby': errorId } : {}

  return (
    <main className="h-full overflow-y-auto bg-bg-grouped pt-safe-top pr-safe-right pb-safe-bottom pl-safe-left">
      {/* method="post" keeps the password out of the address if the script ever fails. */}
      <form method="post" onSubmit={submit} className="mx-auto max-w-sm px-4 pt-[12vh]">
        <h1 className="pb-1 text-center text-[34px] leading-[41px] font-bold">Nudgly</h1>
        <p className="pb-7 text-center text-label-2">Log in to see your calendar.</p>
        <Group
          footer={
            <p id={errorId} role="alert" className="text-[15px] text-accent">
              {error && ERRORS[error]}
            </p>
          }
        >
          <label className={FIELD}>
            <span className="w-24 shrink-0">Email</span>
            <input
              name="email"
              type="email"
              required
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
              className={INPUT}
              {...describedBy}
            />
          </label>
          <label className={FIELD}>
            <span className="w-24 shrink-0">Password</span>
            <input
              name="password"
              type="password"
              required
              autoComplete="current-password"
              enterKeyHint="go"
              className={INPUT}
              {...describedBy}
            />
          </label>
        </Group>
        <Group>
          <ButtonRow type="submit" disabled={isBusy}>
            <span className="flex-1 text-center font-semibold">
              {isBusy ? 'Logging In…' : 'Log In'}
            </span>
          </ButtonRow>
        </Group>
      </form>
    </main>
  )
}
