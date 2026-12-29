import { defineConfig } from 'vitest/config'

// Tests against the local Supabase stack. Part of: npm run test:db
export default defineConfig({
  test: {
    include: ['tests/db/**/*.test.ts'],
    // All files share one database, and the dispatcher works on the items of every user in it.
    fileParallelism: false,
  },
})
