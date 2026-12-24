# Nudgly

Personal calendar and tasks web app, installed as a PWA on iPhone and used in a browser on Mac.
This repository is public: no personal data, real names, private paths or screenshots in any file.

## Commands

Use the Node.js version in `.nvmrc` (`nvm use`). The Edge Function checks need Deno 2.

| Command | What it does |
|---|---|
| `npm run dev` | Dev server (no service worker) |
| `npm run build` | Typecheck and production build into `dist/` |
| `npm run preview` | Serve the production build |
| `npm run check` | Typecheck, lint, unit tests and `test:functions` |
| `.claude/check.sh` | Same, and selects the right Node.js version first |
| `npm run test:e2e` | Build, then Playwright in Chromium and WebKit |
| `npm run test:functions` | Typecheck, lint and unit tests of the Edge Functions (Deno) |
| `npm run db:start`, `db:stop` | Small local Supabase stack, needs a Docker-compatible runtime |
| `npm run test:db` | pgTAP tests against the local stack |
| `npm run secrets:generate` | Create `supabase/functions/.env`, never overwrites it |
| `npm run secrets:copy-dispatch` | Copy `DISPATCH_SECRET` to the macOS clipboard |
| `npm run icons` | Render the PNG icons from `public/icon.svg` and `assets/icon-maskable.svg` |

First e2e run on a machine: `npx playwright install chromium webkit`.

## Structure

- `shared/`: pure logic, no React and no DOM
- `src/app/`: routes and layout choice (`useLayout.ts` holds the only phone/Mac media query)
- `src/features/`: one folder per feature
- `src/components/`: UI used by several features
- `src/lib/`: browser helpers, including `appUpdater.ts` (service worker registration and updates)
- `src/styles/tokens.css`: design tokens for light and dark, exposed to Tailwind in `index.css`
- `src/app/backend.ts`: creates everything that talks to Supabase
- `src/sw.ts`: service worker, including push and notification taps
- `supabase/migrations/`: the only place for schema changes; `supabase/tests/`: pgTAP
- `supabase/functions/<name>/index.ts`: Edge Functions (Deno); `_shared/`: their common code, with
  its tests next to it. Dependencies are inline `npm:` imports with exact versions.
- `supabase/snippets/`: SQL to run by hand in the SQL editor
- `tests/e2e/`: Playwright with a mocked Supabase; unit tests sit next to the code they test

## Rules

- TypeScript is strict. No `any`.
- No secrets in code, logs or tests. Never give a secret a `VITE_` prefix: those values are public.
  Do not read `.env*` files other than `.env.example`.
- Server secrets live in `supabase/functions/.env` (ignored by Git), the Edge Function secrets and
  Supabase Vault, never in the hosting provider of the web app. Never replace the VAPID keys: every
  device would have to subscribe again.
- Never log or return push endpoints, their keys or notification text. Do not filter by endpoint in
  a request from the browser, because the URL ends up in server logs.
- New tables need row level security, explicit grants (none for `anon`) and pgTAP tests.
- Use publishable and secret keys, not the legacy `anon` and `service_role` keys.
- `supabase db push` works on the local database unless `--remote` is given. Never run
  `supabase config push`, because `supabase/config.toml` describes the local stack.
- All-day dates are plain `YYYY-MM-DD` values. Never turn them into a UTC midnight timestamp.
- Pure logic goes in `shared/`, with unit tests.
- The week starts on Monday.
- The service worker caches app files only. Never cache API responses.
- Every push must show a notification, or iOS takes the permission away. Ask for permission only in a
  tap handler, with nothing awaited before it.
- Pushes are declarative (`web_push: 8030`), because iOS often does not tell the service worker about
  a tapped notification. The system opens `navigate` itself, so that URL must be absolute.
- Never reload the page for an update unless the user pressed Update in that tab.
- Colors come from the tokens. The look is a classic flat calendar: no cards, gradients, glass or
  heavy shadows. UI text is in English.
- Fix the cause of a failing test. Do not disable, skip or weaken tests to get a pass.
