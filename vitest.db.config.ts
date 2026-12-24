import { defineConfig } from 'vitest/config'

// Tests against the local Supabase stack. Part of: npm run test:db
export default defineConfig({
  test: { include: ['tests/db/**/*.test.ts'] },
})
