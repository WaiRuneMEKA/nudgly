// Test helpers: plays the browser and the push service, written from the RFCs with Web Crypto and
// without the push library, so that the tests do not check the library against itself.
import type { StoredSubscription, VapidKeys } from './push.ts'

const encoder = new TextEncoder()

export function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (char) =>
    char.charCodeAt(0),
  )
}

function concat(...parts: Uint8Array[]) {
  return Uint8Array.from(parts.flatMap((part) => [...part]))
}

export async function createVapidKeys(subject = 'https://nudgly.example'): Promise<VapidKeys> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])
  const { d } = await crypto.subtle.exportKey('jwk', pair.privateKey)
  const publicKey = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  return { subject, publicKey: toBase64Url(publicKey), privateKey: d ?? '' }
}

export interface TestDevice {
  subscription: StoredSubscription
  decrypt: (body: Uint8Array) => Promise<string>
}

export async function createDevice(id: string, endpoint: string): Promise<TestDevice> {
  const keys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ])
  const publicKey = new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey))
  const authSecret = crypto.getRandomValues(new Uint8Array(16))

  async function hkdf(
    salt: Uint8Array<ArrayBuffer>,
    input: Uint8Array<ArrayBuffer>,
    info: Uint8Array<ArrayBuffer>,
    length: number,
  ) {
    const key = await crypto.subtle.importKey('raw', input, 'HKDF', false, ['deriveBits'])
    return new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt, info },
        key,
        length * 8,
      ),
    )
  }

  return {
    subscription: {
      id,
      endpoint,
      p256dh: toBase64Url(publicKey),
      auth: toBase64Url(authSecret),
    },
    /** RFC 8291 (message encryption) on top of RFC 8188 (aes128gcm). */
    async decrypt(body) {
      const salt = concat(body.subarray(0, 16))
      const keyLength = body[20]
      const senderKey = concat(body.subarray(21, 21 + keyLength))
      const record = concat(body.subarray(21 + keyLength))
      const sender = await crypto.subtle.importKey(
        'raw',
        senderKey,
        { name: 'ECDH', namedCurve: 'P-256' },
        false,
        [],
      )
      const shared = new Uint8Array(
        await crypto.subtle.deriveBits({ name: 'ECDH', public: sender }, keys.privateKey, 256),
      )
      const keyInfo = concat(encoder.encode('WebPush: info\0'), publicKey, senderKey)
      const input = await hkdf(authSecret, shared, keyInfo, 32)
      const contentKey = await hkdf(salt, input, encoder.encode('Content-Encoding: aes128gcm\0'), 16)
      const nonce = await hkdf(salt, input, encoder.encode('Content-Encoding: nonce\0'), 12)
      const key = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['decrypt'])
      const padded = new Uint8Array(
        await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, record),
      )
      const end = padded.lastIndexOf(2)
      if (padded.subarray(end + 1).some((byte) => byte !== 0)) throw new Error('Bad padding')
      return new TextDecoder().decode(padded.subarray(0, end))
    },
  }
}

export interface VapidClaims {
  aud: string
  exp: number
  sub: string
}

/** RFC 8292: checks the signature of the Authorization header and returns the claims. */
export async function verifyVapid(authorization: string, publicKey: string): Promise<VapidClaims> {
  const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), ?k=(.+)$/.exec(authorization)
  if (!match) throw new Error('Not a vapid header')
  const [, header, claims, signature, key] = match
  if (key !== publicKey) throw new Error('Wrong public key')
  const decode = (part: string) =>
    JSON.parse(new TextDecoder().decode(fromBase64Url(part))) as unknown
  if ((decode(header) as { alg: string }).alg !== 'ES256') throw new Error('Wrong algorithm')
  const verifyKey = await crypto.subtle.importKey(
    'raw',
    fromBase64Url(publicKey),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify'],
  )
  const isValid = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    verifyKey,
    fromBase64Url(signature),
    encoder.encode(`${header}.${claims}`),
  )
  if (!isValid) throw new Error('Wrong signature')
  return decode(claims) as VapidClaims
}

export interface FakeBackend {
  /** Requests to the database, such as "GET /rest/v1/push_subscriptions". */
  database: { request: string; authorization: string | null }[]
  /** Calls of database functions, in order. */
  rpcCalls: { name: string; args: Record<string, unknown> }[]
  /** Endpoints that received a push message. */
  pushes: string[]
  /** Signs a user token that the function under test accepts. */
  createToken: () => Promise<string>
  restore: () => void
}

/**
 * Sets the environment of the Edge Functions and replaces the network, so that a test can call the
 * real handler. The database always returns the given rows, and its functions return the given answers one
 * after the other. An answer that is a Response is sent as it is. DISPATCH_SECRET is left to the test.
 */
export async function fakeBackend(
  rows: StoredSubscription[],
  answers: Record<string, unknown[]> = {},
): Promise<FakeBackend> {
  const signing = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])
  const publicJwk = await crypto.subtle.exportKey('jwk', signing.publicKey)
  const vapid = await createVapidKeys()
  const env = {
    SUPABASE_URL: 'https://project.supabase.example',
    SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: 'sb_publishable_test' }),
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: 'sb_secret_test' }),
    SUPABASE_JWKS: JSON.stringify({ keys: [{ ...publicJwk, kid: 'test', alg: 'ES256' }] }),
    VAPID_SUBJECT: vapid.subject,
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
  }
  for (const [name, value] of Object.entries(env)) Deno.env.set(name, value)

  const database: FakeBackend['database'] = []
  const rpcCalls: FakeBackend['rpcCalls'] = []
  const pushes: string[] = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    if (url.origin !== env.SUPABASE_URL) {
      pushes.push(request.url)
      return new Response(null, { status: 201 })
    }
    database.push({
      request: `${request.method} ${url.pathname}`,
      authorization: request.headers.get('authorization'),
    })
    const [, name] = url.pathname.split('/rpc/')
    if (name !== undefined) {
      rpcCalls.push({ name, args: (await request.json()) as Record<string, unknown> })
      const answer = answers[name]?.shift()
      return answer instanceof Response ? answer : Response.json(answer ?? null)
    }
    return request.method === 'GET' ? Response.json(rows) : new Response(null, { status: 204 })
  }

  return {
    database,
    rpcCalls,
    pushes,
    async createToken() {
      const encode = (value: unknown) => toBase64Url(encoder.encode(JSON.stringify(value)))
      const header = encode({ alg: 'ES256', typ: 'JWT', kid: 'test' })
      const claims = encode({
        sub: '00000000-0000-4000-8000-00000000000a',
        role: 'authenticated',
        aud: 'authenticated',
        exp: Math.floor(Date.now() / 1000) + 600,
      })
      const signature = await crypto.subtle.sign(
        { name: 'ECDSA', hash: 'SHA-256' },
        signing.privateKey,
        encoder.encode(`${header}.${claims}`),
      )
      return `${header}.${claims}.${toBase64Url(new Uint8Array(signature))}`
    },
    restore() {
      globalThis.fetch = originalFetch
      for (const name of Object.keys(env)) Deno.env.delete(name)
    },
  }
}
