import type { AppClient } from '../../lib/supabase'
import { SESSION_KEY } from '../../lib/supabase'
import { withTimeout } from '../../lib/withTimeout'

export type LogInError = 'wrong-credentials' | 'too-many-attempts' | 'unreachable' | 'unknown'

export interface Session {
  subscribe: (listener: () => void) => () => void
  isSignedIn: () => boolean
  /** Returns null on success. */
  logIn: (email: string, password: string) => Promise<LogInError | null>
  /** Ends the session on this device only. Never rejects, and also works offline. */
  end: () => Promise<void>
}

const END_TIMEOUT_MS = 3000

function hasStoredSession(): boolean {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null')
    return typeof value === 'object' && value !== null && 'refresh_token' in value
  } catch {
    return false
  }
}

/**
 * Tracks whether someone is signed in on this device. The stored session decides, not the answer
 * of the auth server: offline with an expired token the client reports no session, although it
 * keeps the stored one and refreshes it later. The app must still open then.
 */
export function createSession(client: AppClient): Session {
  const listeners = new Set<() => void>()
  let signedIn = hasStoredSession()

  function setSignedIn(value: boolean) {
    if (signedIn === value) return
    signedIn = value
    listeners.forEach((listener) => {
      listener()
    })
  }

  client.auth.onAuthStateChange((event, session) => {
    setSignedIn(event !== 'SIGNED_OUT' && (session !== null || hasStoredSession()))
  })

  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    isSignedIn: () => signedIn,

    async logIn(email, password) {
      const { error } = await client.auth.signInWithPassword({ email, password })
      if (!error) return null
      if (error.code === 'invalid_credentials') return 'wrong-credentials'
      if (error.status === 429) return 'too-many-attempts'
      return error.name === 'AuthRetryableFetchError' ? 'unreachable' : 'unknown'
    },

    async end() {
      try {
        // "local" leaves the other devices signed in.
        await withTimeout(client.auth.signOut({ scope: 'local' }), END_TIMEOUT_MS)
      } catch {
        // Offline with an expired token the client first retries for up to 30 seconds.
      }
      if (hasStoredSession()) localStorage.removeItem(SESSION_KEY)
      setSignedIn(false)
    },
  }
}
