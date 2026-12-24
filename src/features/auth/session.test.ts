import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createAppClient, SESSION_KEY } from '../../lib/supabase'
import { createSession } from './session'

const HOUR = 3600
const config = {
  supabaseUrl: 'https://project.supabase.example',
  supabaseKey: 'sb_publishable_test',
  vapidPublicKey: '',
}

function storeSession(expiresIn: number) {
  localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({
      access_token: 'header.payload.signature',
      refresh_token: 'refresh',
      token_type: 'bearer',
      expires_in: HOUR,
      expires_at: Math.floor(Date.now() / 1000) + expiresIn,
      user: { id: 'user-1' },
    }),
  )
}

/** The real client with a fake network. */
function setup(respond: (url: string) => Response | Error) {
  const requests: string[] = []
  vi.stubGlobal('fetch', (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input)
    requests.push(url)
    const answer = respond(url)
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)
  })
  const client = createAppClient(config)
  return { session: createSession(client), client, requests }
}

const offline = () => new TypeError('Failed to fetch')

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

test('starts signed out without a stored session', async () => {
  const { session } = setup(offline)
  expect(session.isSignedIn()).toBe(false)
  await vi.advanceTimersByTimeAsync(1000)
  expect(session.isSignedIn()).toBe(false)
})

test('stays signed in offline, even when the token has expired', async () => {
  storeSession(-HOUR)
  const { session, requests } = setup(offline)
  const listener = vi.fn()
  session.subscribe(listener)
  expect(session.isSignedIn()).toBe(true)
  await vi.advanceTimersByTimeAsync(120_000)
  expect(requests.length).toBeGreaterThan(0)
  expect(session.isSignedIn()).toBe(true)
  expect(listener).not.toHaveBeenCalled()
})

test('is signed out when the server refuses the expired session', async () => {
  storeSession(-HOUR)
  const { session } = setup(() =>
    Response.json({ code: 'refresh_token_not_found', message: 'gone' }, { status: 400 }),
  )
  expect(session.isSignedIn()).toBe(true)
  await vi.advanceTimersByTimeAsync(1000)
  expect(session.isSignedIn()).toBe(false)
})

test('ending the session signs out this device only', async () => {
  storeSession(HOUR)
  const { session, requests } = setup(() => new Response(null, { status: 204 }))
  await session.end()
  expect(session.isSignedIn()).toBe(false)
  expect(localStorage.getItem(SESSION_KEY)).toBeNull()
  expect(requests).toEqual([expect.stringMatching(/\/logout\?scope=local$/)])
})

test('ending the session works offline with an expired token, within seconds', async () => {
  storeSession(-HOUR)
  const { session } = setup(offline)
  const ended = vi.fn()
  void session.end().then(ended)
  await vi.advanceTimersByTimeAsync(3000)
  expect(ended).toHaveBeenCalled()
  expect(session.isSignedIn()).toBe(false)
  expect(localStorage.getItem(SESSION_KEY)).toBeNull()
  // The client gives up later. That must not bring the session back.
  await vi.advanceTimersByTimeAsync(120_000)
  expect(session.isSignedIn()).toBe(false)
})

function refusal(code: string, status: number) {
  const headers = { 'x-supabase-api-version': '2024-01-01' }
  return Response.json({ code, message: code }, { status, headers })
}

test.each([
  [refusal('invalid_credentials', 400), 'wrong-credentials'],
  [refusal('over_request_rate_limit', 429), 'too-many-attempts'],
  [refusal('email_not_confirmed', 400), 'unknown'],
  [refusal('unexpected_failure', 503), 'unreachable'],
  [offline(), 'unreachable'],
])('explains why logging in failed (%#)', async (answer, expected) => {
  const { session } = setup(() => answer)
  expect(await session.logIn('a@example.com', 'password')).toBe(expected)
  expect(session.isSignedIn()).toBe(false)
})
