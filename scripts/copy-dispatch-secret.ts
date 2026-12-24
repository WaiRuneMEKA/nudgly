// Puts DISPATCH_SECRET on the macOS clipboard without showing it. Run with:
// npm run secrets:copy-dispatch
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const file = new URL('../supabase/functions/.env', import.meta.url)

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

let content = ''
try {
  content = readFileSync(file, 'utf8')
} catch {
  fail('supabase/functions/.env does not exist. Run: npm run secrets:generate')
}
const secret = /^DISPATCH_SECRET=(.+)$/m.exec(content)?.[1]?.trim()
if (!secret) fail('DISPATCH_SECRET is missing in supabase/functions/.env')

const { status } = spawnSync('pbcopy', { input: secret, stdio: ['pipe', 'ignore', 'ignore'] })
if (status !== 0) fail('Copying failed. This command needs pbcopy, which is part of macOS.')
console.log('DISPATCH_SECRET is on the clipboard. Paste it, then copy something else.')
