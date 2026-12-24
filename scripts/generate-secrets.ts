// Creates supabase/functions/.env with the secrets of the Edge Functions. Run with:
// npm run secrets:generate. Prints only the public key, which belongs in VITE_VAPID_PUBLIC_KEY.
import { randomBytes, webcrypto } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const file = new URL('../supabase/functions/.env', import.meta.url)

const keys = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
  'sign',
  'verify',
])
const publicKey = Buffer.from(await webcrypto.subtle.exportKey('raw', keys.publicKey))
const { d: privateKey } = await webcrypto.subtle.exportKey('jwk', keys.privateKey)
if (!privateKey) throw new Error('Generating the VAPID key failed')

const content = `VAPID_PUBLIC_KEY=${publicKey.toString('base64url')}
VAPID_PRIVATE_KEY=${privateKey}
VAPID_SUBJECT=https://nudgly.vercel.app
DISPATCH_SECRET=${randomBytes(32).toString('base64url')}
`

try {
  // "wx" fails if the file exists. New VAPID keys would silence every device that is subscribed.
  writeFileSync(file, content, { flag: 'wx', mode: 0o600 })
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  console.error('supabase/functions/.env already exists. Nothing was changed.')
  console.error('New VAPID keys would mean turning on notifications again on every device.')
  process.exit(1)
}

console.log(`Created ${fileURLToPath(file).split('/').slice(-3).join('/')} (readable only by you).`)
console.log('VAPID public key, not a secret. Use it as VITE_VAPID_PUBLIC_KEY:')
console.log(publicKey.toString('base64url'))
