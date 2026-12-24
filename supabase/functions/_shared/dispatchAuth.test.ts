import assert from 'node:assert/strict'
import { rejectDispatch } from './dispatchAuth.ts'

const SECRET = 'a'.repeat(43)

function call(secret: string | undefined, header?: string) {
  const headers: Record<string, string> = header === undefined ? {} : { 'x-dispatch-secret': header }
  return rejectDispatch(
    new Request('https://functions.example/dispatch', { method: 'POST', headers }),
    secret,
  )
}

Deno.test('the right secret is accepted', async () => {
  assert.equal(await call(SECRET, SECRET), null)
})

Deno.test('a missing or wrong secret gets 401', async () => {
  for (const header of [undefined, '', 'a', `${SECRET}a`, `b${SECRET.slice(1)}`]) {
    assert.equal((await call(SECRET, header))?.status, 401, header)
  }
})

Deno.test('without a configured secret everything is refused with a clear log', async (t) => {
  const logged: unknown[] = []
  const original = console.error
  console.error = (...args: unknown[]) => logged.push(...args)
  try {
    for (const secret of [undefined, '', '  ']) {
      await t.step(`secret: ${JSON.stringify(secret)}`, async () => {
        assert.equal((await call(secret, secret))?.status, 500)
        assert.match(String(logged.at(-1)), /DISPATCH_SECRET is not set/)
      })
    }
  } finally {
    console.error = original
  }
})
