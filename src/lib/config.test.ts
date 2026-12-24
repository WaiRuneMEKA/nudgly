import { expect, test } from 'vitest'
import { readConfig } from './config'

const env = {
  VITE_SUPABASE_URL: 'https://project.supabase.example',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  VITE_VAPID_PUBLIC_KEY: 'B'.repeat(87),
}

test('accepts complete settings', () => {
  expect(readConfig(env)).toEqual({
    config: {
      supabaseUrl: 'https://project.supabase.example',
      supabaseKey: 'sb_publishable_test',
      vapidPublicKey: 'B'.repeat(87),
    },
  })
  expect(readConfig({ ...env, VITE_SUPABASE_URL: 'http://localhost:54321' })).toHaveProperty(
    'config',
  )
})

test('names everything that is missing', () => {
  expect(readConfig({})).toEqual({ problems: Object.keys(env) })
})

test.each([
  ['VITE_SUPABASE_URL', 'project.supabase.example'],
  ['VITE_SUPABASE_URL', 'http://project.supabase.example'],
  ['VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_secret_test'],
  ['VITE_VAPID_PUBLIC_KEY', 'short'],
])('refuses a malformed %s: %s', (name, value) => {
  expect(readConfig({ ...env, [name]: value })).toEqual({ problems: [name] })
})
